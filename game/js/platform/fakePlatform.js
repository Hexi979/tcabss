"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.fakePlatform = fakePlatform;
const cloudAdapter_1 = require("./cloudAdapter");
const fakeService_1 = require("./fakeService");
/** 全假环境：编辑器预览、单元测试、断网兜底 */
function fakePlatform(opts = {}) {
    const service = new fakeService_1.FakeService({
        published: { version: 'v1', payload: JSON.stringify({ source: 'fake', cards: 32 }) },
    });
    const cloud = new cloudAdapter_1.CloudAdapter(service.transport, { log: opts.log });
    const memStore = new Map();
    return {
        mode: 'fake',
        cloud,
        config: cloud,
        rank: cloud,
        profile: cloud,
        boot: () => cloud.boot(),
        ping: () => cloud.ping(),
        debug: {
            saveLog(key, text) {
                memStore.set(key, text);
            },
        },
    };
}
