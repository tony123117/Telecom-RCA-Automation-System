// Minimal browser-compatible shim for Node's AsyncLocalStorage

export class AsyncLocalStorage<T> {
    private _store: T | undefined;

    getStore(): T | undefined {
        return this._store;
    }

    run(store: T, fn: (...args: any[]) => any) {
        const prev = this._store;
        this._store = store;
        try {
            return fn();
        } finally {
            this._store = prev;
        }
    }

    enterWith(store: T) {
        this._store = store;
    }
}
