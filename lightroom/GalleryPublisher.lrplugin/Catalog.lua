--[[
	What the plugin reads from the catalogue so that a republish where only the metadata changed
	(keywords, caption, capture time) can skip rendering a photo at all.

	- fingerprint(photo, settings) hashes everything that decides the rendered image: the photo's
	  Develop settings, its rotation and source file, and the publish service's export settings.
	  It's sent with every upload and kept by the site. When it still matches, the image hasn't
	  changed, so the photo's metadata is sent from here and Lightroom is told to skip rendering it.
	- metadata(photo, settings) is that metadata, as the site would read it from an exported file.

	Anything that can't be read returns nil, and the photo is rendered and uploaded as usual.
	Catalogue reads can yield, so errors are caught with LrTasks.pcall, never plain pcall.
]]

local LrMD5 = import 'LrMD5'
local LrTasks = import 'LrTasks'

local Catalog = {}

-- Bump when the fingerprint covers something new, so that photos published before the change are
-- rendered once more rather than trusted.
local FINGERPRINT_VERSION = 1

-- Export settings that change the rendered file, read by name. Any others found on the settings
-- with these prefixes are included too, so ones added by newer versions of Lightroom count.
local EXPORT_KEYS = {
	'LR_format', 'LR_export_colorSpace', 'LR_export_bitDepth', 'LR_jpeg_quality',
	'LR_jpeg_useLimitSize', 'LR_jpeg_limitSize', 'LR_size_doConstrain', 'LR_size_doNotEnlarge',
	'LR_size_maxHeight', 'LR_size_maxWidth', 'LR_size_megapixels', 'LR_size_percentage',
	'LR_size_resizeType', 'LR_size_resolution', 'LR_size_resolutionUnits', 'LR_size_units',
	'LR_outputSharpeningOn', 'LR_outputSharpeningMedia', 'LR_outputSharpeningLevel',
	'LR_useWatermark', 'LR_watermarking_id', 'LR_embeddedMetadataOption',
	'LR_minimizeEmbeddedMetadata', 'LR_removeFaceMetadata', 'LR_metadata_keywordOptions',
}
local EXPORT_PREFIXES = {
	'LR_size_', 'LR_jpeg_', 'LR_export_', 'LR_outputSharpening', 'LR_watermark', 'LR_useWatermark',
}

-- Photo properties outside the Develop settings that change the image. Not the file's size or
-- date: a DNG or JPEG gets its keywords written into it, which would change those every time.
local RAW_KEYS = { 'path', 'orientation', 'dimensions' }

--- A stable text form of a value: tables with their keys sorted, functions and the like by type.
local function serialize(value, out)
	local kind = type(value)
	if kind == 'table' then
		local keys = {}
		for k in pairs(value) do keys[#keys + 1] = k end
		table.sort(keys, function(a, b)
			if type(a) ~= type(b) then return type(a) < type(b) end
			if type(a) == 'number' or type(a) == 'string' then return a < b end
			return tostring(a) < tostring(b)
		end)
		out[#out + 1] = '{'
		for _, k in ipairs(keys) do
			serialize(k, out)
			out[#out + 1] = '='
			serialize(value[k], out)
			out[#out + 1] = ';'
		end
		out[#out + 1] = '}'
	elseif kind == 'string' then
		out[#out + 1] = string.format('%q', value)
	elseif kind == 'number' then
		out[#out + 1] = string.format('%.17g', value)
	elseif kind == 'boolean' then
		out[#out + 1] = tostring(value)
	else
		out[#out + 1] = '<' .. kind .. '>'
	end
end

local function hex(digest)
	if #digest == 16 then
		return (digest:gsub('.', function(c) return string.format('%02x', c:byte()) end))
	end
	return digest:lower()
end

local function startsWithAny(key, prefixes)
	for _, prefix in ipairs(prefixes) do
		if key:sub(1, #prefix) == prefix then return true end
	end
	return false
end

local function exportSettings(settings)
	local result = {}
	for _, key in ipairs(EXPORT_KEYS) do result[key] = settings[key] end
	-- The settings may be a property table that can't be walked; the named keys are enough then.
	LrTasks.pcall(function()
		for key, value in pairs(settings) do
			if type(key) == 'string' and startsWithAny(key, EXPORT_PREFIXES) then result[key] = value end
		end
	end)
	return result
end

local function isVideo(photo)
	local ok, format = LrTasks.pcall(function() return photo:getRawMetadata('fileFormat') end)
	return not ok or format == 'VIDEO'
end

--- A hex MD5 of what decides the rendered image, or nil for a video or when it can't be read.
function Catalog.fingerprint(photo, settings)
	if isVideo(photo) then return nil end
	local ok, result = LrTasks.pcall(function()
		local develop = photo:getDevelopSettings()
		if type(develop) ~= 'table' then return nil end
		local raw = {}
		for _, key in ipairs(RAW_KEYS) do
			local found, value = LrTasks.pcall(function() return photo:getRawMetadata(key) end)
			if found then raw[key] = value end
		end
		local out = {}
		serialize({
			version = FINGERPRINT_VERSION,
			develop = develop,
			raw = raw,
			export = exportSettings(settings),
		}, out)
		return hex(LrMD5.digest(table.concat(out)))
	end)
	return ok and result or nil
end

--- Whether the export embeds the caption and keywords (not “Copyright Only” and the like).
local function embedsDescription(settings)
	if settings.LR_minimizeEmbeddedMetadata == true then return false end
	local option = settings.LR_embeddedMetadataOption
	return option == nil or tostring(option):sub(1, 3) == 'all'
end

--- The caption, keywords and capture time the site would read from this photo's exported file,
--- or nil when they can't be worked out here. Person keywords can't be told apart from the
--- others, so with “Remove Person Info” on, the photo is always rendered.
function Catalog.metadata(photo, settings)
	if settings.LR_removeFaceMetadata == true then return nil end
	local ok, result = LrTasks.pcall(function()
		local metadata = { keywords = {} }
		if embedsDescription(settings) then
			local caption = photo:getFormattedMetadata('caption')
			if type(caption) == 'string' and caption ~= '' then metadata.caption = caption end
			local keywords = photo:getFormattedMetadata('keywordTagsForExport') or ''
			for keyword in tostring(keywords):gmatch('[^,]+') do
				keyword = keyword:gsub('^%s+', ''):gsub('%s+$', '')
				if keyword ~= '' then metadata.keywords[#metadata.keywords + 1] = keyword end
			end
		end
		local taken = photo:getRawMetadata('dateTimeOriginalISO8601')
		if type(taken) == 'string' then
			metadata.takenAt = taken:match('^(%d%d%d%d%-%d%d%-%d%dT%d%d:%d%d:%d%d)')
		end
		return metadata
	end)
	return ok and result or nil
end

return Catalog
