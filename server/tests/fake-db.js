/**
 * 本地假数据库：只实现 core.js 用到的子集，用于契约测试，不连真实云开发。
 * 支持：doc(id).get/set/remove、add、where(等值或 {_lt/_gt/_gte/_lte})、orderBy、skip、limit、count。
 */
let seq = 0;

function clone(v) {
  return JSON.parse(JSON.stringify(v));
}

function match(docVal, cond) {
  if (cond && typeof cond === 'object' && !Array.isArray(cond)) {
    for (const [op, val] of Object.entries(cond)) {
      if (op === '_lt' && !(docVal < val)) return false;
      if (op === '_gt' && !(docVal > val)) return false;
      if (op === '_gte' && !(docVal >= val)) return false;
      if (op === '_lte' && !(docVal <= val)) return false;
      if (op === '_eq' && !(docVal === val)) return false;
    }
    return true;
  }
  return docVal === cond;
}

class DocRef {
  constructor(store, name, id) {
    this.store = store;
    this.name = name;
    this.id = id;
  }
  async get() {
    const coll = this.store.ensure(this.name);
    if (!coll.has(this.id)) {
      const err = new Error('document not exist');
      err.errCode = -1;
      throw err;
    }
    return { data: clone(coll.get(this.id)) };
  }
  async set({ data }) {
    const coll = this.store.ensure(this.name);
    const doc = Object.assign({}, clone(data), { _id: this.id });
    coll.set(this.id, doc);
    return { _id: this.id, stats: { updated: 1 } };
  }
  async remove() {
    this.store.ensure(this.name).delete(this.id);
    return { stats: { removed: 1 } };
  }
}

class Query {
  constructor(store, name, cond) {
    this.store = store;
    this.name = name;
    this.cond = cond || {};
    this.orders = [];
    this._skip = 0;
    this._limit = 1000;
  }
  orderBy(field, dir) {
    this.orders.push([field, dir]);
    return this;
  }
  skip(n) {
    this._skip = n;
    return this;
  }
  limit(n) {
    this._limit = n;
    return this;
  }
  rows() {
    const coll = this.store.ensure(this.name);
    let rows = Array.from(coll.values()).filter((doc) =>
      Object.keys(this.cond).every((k) => match(doc[k], this.cond[k]))
    );
    for (const [field, dir] of this.orders.slice().reverse()) {
      rows.sort((a, b) => {
        const x = a[field];
        const y = b[field];
        if (x === y) return 0;
        const gt = x > y ? 1 : -1;
        return dir === 'desc' ? -gt : gt;
      });
    }
    return rows;
  }
  async get() {
    const rows = this.rows().slice(this._skip, this._skip + this._limit);
    return { data: clone(rows) };
  }
  async count() {
    return { total: this.rows().length };
  }
}

class Collection {
  constructor(store, name) {
    this.store = store;
    this.name = name;
  }
  doc(id) {
    return new DocRef(this.store, this.name, id);
  }
  where(cond) {
    return new Query(this.store, this.name, cond);
  }
  orderBy(field, dir) {
    return new Query(this.store, this.name, {}).orderBy(field, dir);
  }
  async add({ data }) {
    const coll = this.store.ensure(this.name);
    const id = data._id || `id_${++seq}`;
    coll.set(id, Object.assign({}, clone(data), { _id: id }));
    return { _id: id };
  }
}

class FakeDb {
  constructor() {
    this.tables = new Map();
  }
  ensure(name) {
    if (!this.tables.has(name)) this.tables.set(name, new Map());
    return this.tables.get(name);
  }
  collection(name) {
    return new Collection(this, name);
  }
  async createCollection(name) {
    if (this.tables.has(name)) {
      const err = new Error('collection already exists');
      err.errMsg = 'collection already exists';
      throw err;
    }
    this.tables.set(name, new Map());
  }
}

module.exports = { FakeDb };
