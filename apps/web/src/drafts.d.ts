export interface QueuedReport {
    key: string;
    text: string;
    pseudonym: string;
    originKind: string;
}
export declare const loadDraft: () => string;
export declare const saveDraft: (text: string) => void;
export declare function loadQueue(): QueuedReport[];
export declare const enqueue: (r: QueuedReport) => void;
export declare const dequeue: (key: string) => void;
export declare const queueLength: () => number;
export declare function clearDeviceDrafts(): void;
/** Sends queued reports one at a time. A report leaves the queue only after the server accepted it (or recognised it as a duplicate). */
export declare function flushQueue(send: (r: QueuedReport) => Promise<unknown>): Promise<number>;
export declare function useOnline(): boolean;
