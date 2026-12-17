// Persistent JSON "database". Every change is written to disk (atomic temp-file + rename)
// BEFORE it is committed in memory, so a restart never loses acknowledged data.
import { promises as fs } from 'node:fs';
import path from 'node:path';

const emptyDb = () => ({ version: 1, counters: { order: 0, customer: 0 }, customers: [], orders: [] });

export class Store {
  constructor(file) {
    this.file = file;
    this.data = null;
    this.queue = Promise.resolve(); // serialises writes so two orders can never get the same number
  }

  async init() {
    await fs.mkdir(path.dirname(this.file), { recursive: true });
    try {
      this.data = JSON.parse(await fs.readFile(this.file, 'utf8'));
    } catch (err) {
      if (err.code !== 'ENOENT') throw new Error(`Cannot load database ${this.file}: ${err.message}`);
      this.data = emptyDb();
      await this.#persist(this.data);
    }
  }

  read(fn) { return fn(this.data); }

  // fn works on a draft copy. If fn throws, nothing is saved.
  transaction(fn) {
    const run = async () => {
      const draft = structuredClone(this.data);
      const result = await fn(draft);
      await this.#persist(draft);
      this.data = draft;
      return result;
    };
    const p = this.queue.then(run);
    this.queue = p.catch(() => {});
    return p;
  }

  async #persist(data) {
    const tmp = `${this.file}.${process.pid}.tmp`;
    await fs.writeFile(tmp, JSON.stringify(data, null, 2));
    await fs.rename(tmp, this.file);
  }
}
