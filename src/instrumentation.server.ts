/**
 * OpenTelemetry tracing. With OTEL_EXPORTER_OTLP_ENDPOINT (or OTEL_EXPORTER_OTLP_TRACES_ENDPOINT)
 * set, SvelteKit's own spans (each request, the handle hook, every load and form action) are sent
 * over OTLP to any collector: Grafana Tempo, Jaeger, Honeycomb, Axiom, SigNoz and so on. The
 * exporter reads the standard variables too (OTEL_EXPORTER_OTLP_HEADERS for an API key,
 * OTEL_SERVICE_NAME, OTEL_TRACES_SAMPLER_ARG for the share of requests to trace).
 *
 * This runs before the app loads (server.js imports it first). Without an endpoint it does
 * nothing, and the spans SvelteKit makes cost next to nothing.
 */
const endpoint =
	process.env.OTEL_EXPORTER_OTLP_TRACES_ENDPOINT || process.env.OTEL_EXPORTER_OTLP_ENDPOINT;

if (endpoint && process.env.OTEL_SDK_DISABLED !== 'true') {
	const [api, hooks, core, sdk, exporter, resources] = await Promise.all([
		import('@opentelemetry/api'),
		import('@opentelemetry/context-async-hooks'),
		import('@opentelemetry/core'),
		import('@opentelemetry/sdk-trace'),
		import('@opentelemetry/exporter-trace-otlp-proto'),
		import('@opentelemetry/resources')
	]);
	api.context.setGlobalContextManager(new hooks.AsyncLocalStorageContextManager().enable());
	api.propagation.setGlobalPropagator(
		new core.CompositePropagator({
			propagators: [new core.W3CTraceContextPropagator(), new core.W3CBaggagePropagator()]
		})
	);
	const ratio = Number(process.env.OTEL_TRACES_SAMPLER_ARG ?? 1);
	const spans = new exporter.OTLPTraceExporter();
	const provider = new sdk.TracerProvider({
		resource: resources.defaultResource().merge(
			resources.resourceFromAttributes({
				'service.name': process.env.OTEL_SERVICE_NAME || 'portfolio-gallery'
			})
		),
		sampler: new sdk.ParentBasedSampler({
			root: new sdk.TraceIdRatioBasedSampler(Number.isFinite(ratio) ? ratio : 1)
		}),
		// Serverless instances may stop as soon as they've answered, so spans go straight away.
		spanProcessors: [
			process.env.VERCEL
				? new sdk.SimpleSpanProcessor({ exporter: spans })
				: new sdk.BatchSpanProcessor({ exporter: spans })
		]
	});
	api.trace.setGlobalTracerProvider(provider);
	// server.js flushes what's left when the server stops.
	(globalThis as { __galleryTracing?: { shutdown(): Promise<void> } }).__galleryTracing = provider;
	console.log(`[gallery] Sending traces to ${endpoint}`);
}

export {};
