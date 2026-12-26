export interface RetryOptions {
	retries?: number;
	baseDelayMs?: number;
	maxDelayMs?: number;
	shouldRetry?: (error: unknown, attempt: number) => boolean;
}

/**
 * Execute an async operation with jittered exponential backoff
 * for transient network and serverless cold-start errors.
 */
export async function withRetry<T>(fn: () => Promise<T>, options: RetryOptions = {}): Promise<T> {
	const retries = options.retries ?? 3;
	const baseDelayMs = options.baseDelayMs ?? 250;
	const maxDelayMs = options.maxDelayMs ?? 4000;
	const shouldRetry =
		options.shouldRetry ??
		((error: unknown) => {
			if (error instanceof TypeError) return true; // network fetch failures
			if (typeof error === 'object' && error !== null && 'status' in error) {
				const status = Number((error as { status: unknown }).status);
				return status === 429 || status >= 500;
			}
			return false;
		});

	let lastError: unknown;
	for (let attempt = 0; attempt <= retries; attempt += 1) {
		try {
			return await fn();
		} catch (error) {
			lastError = error;
			if (attempt >= retries || !shouldRetry(error, attempt)) {
				throw error;
			}
			const expDelay = Math.min(maxDelayMs, baseDelayMs * 2 ** attempt);
			const jitter = Math.floor(Math.random() * Math.max(50, expDelay * 0.25));
			await new Promise((resolve) => setTimeout(resolve, expDelay + jitter));
		}
	}

	throw lastError;
}

export function downloadTextFile(filename: string, content: string, mimeType: string): void {
	const blob = new Blob([content], { type: mimeType });
	const url = URL.createObjectURL(blob);
	const link = document.createElement('a');
	link.href = url;
	link.download = filename;
	document.body.appendChild(link);
	link.click();
	link.remove();
	URL.revokeObjectURL(url);
}
