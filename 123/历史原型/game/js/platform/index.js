"use strict";
var __createBinding = (this && this.__createBinding) || (Object.create ? (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    var desc = Object.getOwnPropertyDescriptor(m, k);
    if (!desc || ("get" in desc ? !m.__esModule : desc.writable || desc.configurable)) {
      desc = { enumerable: true, get: function() { return m[k]; } };
    }
    Object.defineProperty(o, k2, desc);
}) : (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    o[k2] = m[k];
}));
var __exportStar = (this && this.__exportStar) || function(m, exports) {
    for (var p in m) if (p !== "default" && !Object.prototype.hasOwnProperty.call(exports, p)) __createBinding(exports, m, p);
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.FakeService = exports.CloudAdapter = void 0;
exports.createPlatform = createPlatform;
/**
 * platform 入口：宿主探测 + 端口装配。app 层只从这里拿三件套，不关心背后是 wx 还是假服务。
 * 注意：PlatformPorts / PlatformOptions 定义在 types.ts，app 层只允许引用类型，不引入本文件。
 */
const cloudAdapter_1 = require("./cloudAdapter");
const fakePlatform_1 = require("./fakePlatform");
function createPlatform(opts = {}) {
    if (!opts.forceFake) {
        const cloud = cloudAdapter_1.CloudAdapter.fromWx({ log: opts.log });
        if (cloud) {
            const g = globalThis;
            if (opts.envId && g.wx && g.wx.cloud && typeof g.wx.cloud.init === 'function') {
                try {
                    g.wx.cloud.init({ env: opts.envId, traceUser: true });
                }
                catch (e) {
                    if (opts.log)
                        opts.log('[platform] wx.cloud.init 失败', e);
                }
            }
            return {
                mode: 'cloud',
                cloud,
                config: cloud,
                rank: cloud,
                profile: cloud,
                boot: () => cloud.boot(),
                ping: () => cloud.ping(),
                debug: {
                    saveLog(key, text) {
                        try {
                            g.wx.setStorageSync(key, text);
                        }
                        catch (e) {
                            /* 掉盘不致命，调试用途 */
                        }
                    },
                },
            };
        }
    }
    return (0, fakePlatform_1.fakePlatform)(opts);
}
var cloudAdapter_2 = require("./cloudAdapter");
Object.defineProperty(exports, "CloudAdapter", { enumerable: true, get: function () { return cloudAdapter_2.CloudAdapter; } });
var fakeService_1 = require("./fakeService");
Object.defineProperty(exports, "FakeService", { enumerable: true, get: function () { return fakeService_1.FakeService; } });
__exportStar(require("./types"), exports);
