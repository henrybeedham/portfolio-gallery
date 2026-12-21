import type { Readable } from 'node:stream';

/** Where photos, videos, the hero image and backups are kept. */
export type StorageConfig =
	| { kind: 'local' }
	| {
			kind: 's3';
			/** Which service the settings came from, for the form: aws, r2, b2, wasabi or other. */
			preset: string;
			/** https://s3.eu-west-2.amazonaws.com, https://<account>.r2.cloudflarestorage.com… */
			endpoint: string;
			region: string;
			bucket: string;
			accessKeyId: string;
			secretAccessKey: string;
			/** bucket in the path (MinIO, R2) rather than in the host name (AWS). */
			pathStyle: boolean;
	  }
	| {
			kind: 'blob';
			/** A read-write token; BLOB_READ_WRITE_TOKEN is used when this is empty. */
			token: string;
	  };

export type StorageKind = StorageConfig['kind'];

export interface ObjectInfo {
	size: number;
	modified: Date;
}

export interface ServeOptions {
	type: string;
	cacheControl: string;
	/** Content-Disposition, for downloads with the original file name. */
	disposition?: string;
}

/** A presigned request a client makes itself, uploading straight to the storage. */
export interface DirectUpload {
	url: string;
	method: 'PUT';
	headers: Record<string, string>;
}

export interface Storage {
	readonly kind: StorageKind;
	/** Files kept on this machine's disk, which other code may read directly. */
	readonly local: boolean;
	/** Saves a buffer, or a file on this machine (`move` lets local storage rename it into place). */
	put(
		key: string,
		body: Buffer | { file: string; move?: boolean },
		options: { contentType: string }
	): Promise<void>;
	/** `fresh` skips any cache in front of the storage, for a file that may just have been replaced. */
	read(key: string, options?: { fresh?: boolean }): Promise<Buffer | null>;
	/** A stream of the object from `start` (a byte offset), or null if there isn't one. */
	stream(key: string, start?: number): Promise<Readable | null>;
	stat(key: string): Promise<ObjectInfo | null>;
	delete(keys: string[]): Promise<void>;
	/** Copies within the storage, without downloading it. */
	copy(from: string, to: string): Promise<void>;
	list(prefix: string): AsyncIterable<{ key: string } & ObjectInfo>;
	/**
	 * Answers a visitor's request for the object: streamed with byte ranges from local disk, or a
	 * redirect to a short-lived signed URL. Null if it isn't there (local only; remote storage
	 * isn't asked, to keep requests fast).
	 */
	serve(request: Request, key: string, options: ServeOptions): Promise<Response | null>;
	/**
	 * A signed URL the browser can load the object from itself, the same for a few hours so it can
	 * cache what it points to (window.ts). Null for local storage, which the app serves.
	 */
	url(key: string, options: ServeOptions): Promise<string | null>;
	/** A presigned upload for a client to send a file straight here, or null for local storage. */
	directUpload(key: string, contentType: string, size: number): Promise<DirectUpload | null>;
	/** Checks the settings work: writes, reads and deletes a small file. Returns a problem or null. */
	test(): Promise<string | null>;
}
