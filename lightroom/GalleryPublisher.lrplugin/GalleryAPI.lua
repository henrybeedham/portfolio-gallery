--[[
	Talks to the gallery's /api/lightroom endpoints. Every call must run inside an LrTasks task,
	because LrHttp waits for the network. Failures raise an error with a message fit to show.
]]

local LrHttp = import 'LrHttp'
local LrFileUtils = import 'LrFileUtils'
local LrTasks = import 'LrTasks'
local LrDate = import 'LrDate'
local LrMD5 = import 'LrMD5'

local JSON = require 'JSON'

local API = {}

--- Raises a message without Lua's file and line prefix, so it reads well in Lightroom's dialogs.
local function fail(message)
	error(message, 0)
end

-- Matches the browser uploader: each request stays well inside a proxy's time limit. The site can
-- ask for smaller pieces (serverless hosts limit a request to 4.5 MB); see chunkSize below.
local CHUNK_SIZE = 8 * 1024 * 1024
local RETRIES = 5

local function baseUrl(settings)
	local url = (settings.serverUrl or ''):gsub('%s', ''):gsub('/+$', '')
	if url == '' then fail('Add your site’s address in the publish service settings.') end
	if not url:match('^https?://') then url = 'https://' .. url end
	return url
end

local function authHeaders(settings, extra)
	local token = (settings.token or ''):gsub('%s', '')
	if token == '' then fail('Add an API token in the publish service settings.') end
	local headers = {
		{ field = 'Authorization', value = 'Bearer ' .. token },
		{ field = 'Accept', value = 'application/json' },
	}
	for _, header in ipairs(extra or {}) do headers[#headers + 1] = header end
	return headers
end

--- Turns an LrHttp reply into data, or raises a readable error.
local function reply(body, headers)
	if not headers or not headers.status then
		local reason = headers and headers.error and headers.error.name or 'no response'
		fail('Couldn’t reach the site (' .. tostring(reason) .. '). Check the address and your connection.')
	end
	local ok, data = pcall(JSON.decode, body)
	if not ok then data = nil end
	if headers.status >= 400 then
		local message = type(data) == 'table' and type(data.message) == 'string' and data.message
		fail(message or ('The site replied with error ' .. headers.status .. '.'))
	end
	return data or {}, headers.status
end

function API.get(settings, path)
	return reply(LrHttp.get(baseUrl(settings) .. path, authHeaders(settings), 60))
end

function API.post(settings, path, body)
	local headers = authHeaders(settings, { { field = 'Content-Type', value = 'application/json' } })
	return reply(LrHttp.post(baseUrl(settings) .. path, JSON.encode(body or {}), headers, 'POST', 60))
end

--- A file from the site, such as the plugin's own update. Returns its bytes.
function API.download(settings, path)
	local body, headers = LrHttp.get(baseUrl(settings) .. path, authHeaders(settings), 120)
	if not headers or not headers.status or headers.status >= 400 or not body then
		reply(body, headers) -- raises a readable message
		fail('The download was empty.')
	end
	return body, headers
end

-- Calls ---------------------------------------------------------------------

function API.ping(settings)
	return API.get(settings, '/api/lightroom')
end

function API.listAlbums(settings)
	return API.get(settings, '/api/lightroom/albums').albums or {}
end

--- The jobs to link a new album to, and whether the site has Jobs turned on at all.
function API.listJobs(settings)
	local response = API.get(settings, '/api/lightroom/jobs')
	return response.jobs or {}, response.enabled ~= false
end

--- The album, or nil if it has been deleted on the site.
function API.findAlbum(settings, id)
	local body, headers = LrHttp.get(baseUrl(settings) .. '/api/lightroom/albums/' .. tostring(id),
		authHeaders(settings), 60)
	if headers and headers.status == 404 then return nil end
	return reply(body, headers).album
end

function API.createAlbum(settings, fields)
	local body = { action = 'create', title = fields.title, isPublic = fields.isPublic }
	if fields.jobId and fields.jobId ~= 0 then body.jobId = fields.jobId end
	return API.post(settings, '/api/lightroom/albums', body).album
end

function API.renameAlbum(settings, id, title)
	return API.post(settings, '/api/lightroom/albums/' .. tostring(id), { action = 'rename', title = title }).album
end

function API.deletePhotos(settings, ids)
	local list = {}
	for i, id in ipairs(ids) do list[i] = tonumber(id) end
	return API.post(settings, '/api/lightroom/photos', { action = 'delete', ids = list }).deleted or {}
end

-- Metadata-only republishing ------------------------------------------------

--- A digest as lower-case hex, whether LrMD5 gave hex or raw bytes.
local function hex(digest)
	if #digest == 16 then
		return (digest:gsub('.', function(c) return string.format('%02x', c:byte()) end))
	end
	return digest:lower()
end

local function isMetadataMarker(marker)
	return (marker >= 0xE0 and marker <= 0xEF) or marker == 0xFE
end

--- Splits a rendered JPEG into its metadata segments (EXIF, XMP, IPTC, ICC profile, comments) and
--- an MD5 of everything else, which is the same whenever the image is. Returns nil for anything
--- that isn't a plainly laid-out JPEG, such as a video. Matches splitJpeg in the site's jpeg.ts.
function API.jpegParts(path)
	local file = io.open(path, 'rb')
	if not file then return nil end
	local head = file:read(2)
	if not head or head:byte(1) ~= 0xFF or head:byte(2) ~= 0xD8 then
		file:close()
		return nil
	end
	file:seek('set', 0)
	local data = file:read('*a')
	file:close()

	local metadata, image = {}, {}
	local at = 3 -- where the next marker starts (strings count from 1)
	while at + 3 <= #data do
		local ff, marker = data:byte(at, at + 1)
		if ff ~= 0xFF then return nil end
		if marker == 0xDA then -- the start of the image data, which runs to the end
			image[#image + 1] = data:sub(at)
			return table.concat(metadata), hex(LrMD5.digest(table.concat(image)))
		end
		if marker == 0xFF or marker == 0x01 or (marker >= 0xD0 and marker <= 0xD9) then return nil end
		local high, low = data:byte(at + 2, at + 3)
		local stop = at + 2 + high * 256 + low
		if stop > #data + 1 or stop < at + 4 then return nil end
		local list = isMetadataMarker(marker) and metadata or image
		list[#list + 1] = data:sub(at, stop - 1)
		at = stop
	end
	return nil
end

--- Sends only a republished photo's metadata, when its image hasn't changed. Returns
--- { id = …, url = … } if the site took it, or nil when the whole file needs uploading.
--- `fingerprint` (Catalog.lua), if any, is what the photo was rendered from.
function API.updateMetadata(settings, albumId, photoId, metadata, imageHash, fingerprint)
	local url = baseUrl(settings) .. '/api/lightroom/albums/' .. tostring(albumId) .. '/photos/'
		.. tostring(photoId) .. '/metadata'
	local extra = {
		{ field = 'Content-Type', value = 'application/octet-stream' },
		{ field = 'X-Image-Hash', value = imageHash },
	}
	if fingerprint then extra[#extra + 1] = { field = 'X-Render-Fingerprint', value = fingerprint } end
	local headers = authHeaders(settings, extra)
	local body, response = LrHttp.post(url, metadata, headers, 'POST', 60, #metadata)
	if not response or response.status ~= 200 then return nil end
	local ok, data = pcall(JSON.decode, body)
	return ok and type(data) == 'table' and data.photo or nil
end

--- Before rendering: `photos` is a list of { id, fingerprint, caption, keywords, takenAt } for
--- photos already on the site. The site applies the metadata of those whose fingerprint still
--- matches, so they needn't be rendered. Returns a table from photo id (a string) to
--- { id = …, url = … } for each one it took.
function API.applyCatalogMetadata(settings, albumId, photos)
	local updated = {}
	local path = '/api/lightroom/albums/' .. tostring(albumId) .. '/metadata'
	for first = 1, #photos, 100 do
		local batch = {}
		for i = first, math.min(first + 99, #photos) do batch[#batch + 1] = photos[i] end
		local result = API.post(settings, path, { action = 'update', photos = batch })
		for _, photo in ipairs(result.updated or {}) do updated[tostring(photo.id)] = photo end
	end
	return updated
end

-- Uploads -------------------------------------------------------------------

local seeded = false
local function uploadId()
	if not seeded then
		math.randomseed(math.floor((LrDate.currentTime() % 1e6) * 1000))
		seeded = true
	end
	local digits = {}
	for i = 1, 32 do digits[i] = string.format('%x', math.random(0, 15)) end
	return table.concat(digits)
end

local function encodeURIComponent(s)
	return (s:gsub('[^%w%-_%.!~%*\'%(%)]', function(c) return string.format('%%%02X', c:byte()) end))
end

-- The piece size each site asks for, by address, looked up once per session.
local chunkSizes = {}

local function chunkSize(settings)
	local url = baseUrl(settings)
	if not chunkSizes[url] then
		local ok, data = pcall(API.get, settings, '/api/lightroom')
		local size = ok and type(data) == 'table' and tonumber(data.chunkSize)
		chunkSizes[url] = (size and size >= 1024 * 1024) and size or CHUNK_SIZE
	end
	return chunkSizes[url]
end

--- Sends a file in pieces (8 MB, or what the site asks for), carrying on after dropped connections. With `replaceId`, the
--- photo already on the site is replaced in place. `fingerprint` (Catalog.lua), if any, is what
--- it was rendered from. Returns { id = …, url = … }.
function API.uploadFile(settings, albumId, path, filename, replaceId, fingerprint)
	local size = LrFileUtils.fileAttributes(path).fileSize
	local file = assert(io.open(path, 'rb'))
	local url = baseUrl(settings) .. '/api/lightroom/albums/' .. tostring(albumId) .. '/photos'
	local id = uploadId()
	local offset, failures = 0, 0
	local pieceSize = chunkSize(settings)

	local ok, result = LrTasks.pcall(function()
		while true do
			file:seek('set', offset)
			local chunk = file:read(pieceSize) or ''
			local extra = {
				{ field = 'Content-Type', value = 'application/octet-stream' },
				{ field = 'X-Upload-Id', value = id },
				{ field = 'X-Upload-Offset', value = string.format('%d', offset) },
				{ field = 'X-Upload-Size', value = string.format('%d', size) },
				{ field = 'X-Filename', value = encodeURIComponent(filename) },
			}
			if replaceId and replaceId ~= '' then
				extra[#extra + 1] = { field = 'X-Replace-Photo', value = tostring(replaceId) }
			end
			if fingerprint then
				extra[#extra + 1] = { field = 'X-Render-Fingerprint', value = fingerprint }
			end
			local body, headers = LrHttp.post(url, chunk, authHeaders(settings, extra), 'POST', 120, #chunk)
			local status = headers and headers.status
			local data = status and select(2, pcall(JSON.decode, body))
			if type(data) ~= 'table' then data = {} end

			if status == 200 and data.photo then
				return data.photo
			elseif status == 200 and data.received then
				offset, failures = data.received, 0
			elseif status == 409 and data.received then
				-- The site has a different amount than we thought: carry on from there.
				offset = data.received
				failures = failures + 1
			elseif not status or status >= 500 then
				failures = failures + 1
				LrTasks.sleep(math.min(2 ^ failures, 30))
			else
				reply(body, headers) -- raises the site's message
			end
			if failures > RETRIES then
				fail('The upload kept failing. Check your connection and publish again.')
			end
		end
	end)
	file:close()
	if not ok then error(result, 0) end
	return result
end

return API
