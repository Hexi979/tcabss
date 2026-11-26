"use strict";
/**
 * platform 层端口定义（与《客户端架构说明与接口定义》5.1 表 7、5.3 表 9 对齐）。
 * 只有 platform 目录允许出现 wx / localStorage 等宿主符号；app 与 domain 只依赖这里的接口。
 */
Object.defineProperty(exports, "__esModule", { value: true });
exports.BOARD = exports.CloudConflictError = exports.CloudError = void 0;
/** 服务端返回非 0 code 时抛出，保留原始 code 与 data，调用方按 code 分支处理 */
class CloudError extends Error {
    constructor(code, msg, data) {
        super(msg || `cloud error ${code}`);
        this.name = 'CloudError';
        this.code = code;
        this.data = data ?? {};
    }
}
exports.CloudError = CloudError;
/** 1009：本地存档比云端旧，data.serverSave 是云端那一份 */
class CloudConflictError extends CloudError {
    constructor(data) {
        super(1009, '存档冲突', data);
        this.name = 'CloudConflictError';
        this.serverSave = data.serverSave;
    }
}
exports.CloudConflictError = CloudConflictError;
exports.BOARD = {
    clearTime: 'clear_time',
};
