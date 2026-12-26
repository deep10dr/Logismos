import { generateUuid } from '$lib/utils/security';

export interface ToastItem {
	id: string;
	title: string;
	message?: string;
	variant: 'success' | 'error' | 'warning' | 'info';
	actionLabel?: string;
	onAction?: () => void;
	durationMs: number;
}

class ToastStore {
	items = $state<ToastItem[]>([]);

	push(input: Omit<ToastItem, 'id' | 'durationMs'> & { durationMs?: number }): string {
		const id = generateUuid();
		const durationMs = input.durationMs ?? (input.onAction ? 6500 : 4000);
		this.items = [...this.items, { ...input, id, durationMs }];

		if (durationMs > 0) {
			setTimeout(() => this.dismiss(id), durationMs);
		}
		return id;
	}

	success(title: string, message?: string) {
		return this.push({ title, message, variant: 'success' });
	}

	error(title: string, message?: string) {
		return this.push({ title, message, variant: 'error', durationMs: 5500 });
	}

	warning(title: string, message?: string) {
		return this.push({ title, message, variant: 'warning', durationMs: 5000 });
	}

	info(title: string, message?: string, action?: { label: string; handler: () => void }) {
		return this.push({
			title,
			message,
			variant: 'info',
			actionLabel: action?.label,
			onAction: action?.handler
		});
	}

	dismiss(id: string) {
		this.items = this.items.filter((item) => item.id !== id);
	}
}

export const toastStore = new ToastStore();
