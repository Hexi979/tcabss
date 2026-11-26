"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.peek = peek;
// 故意违规：app 层直接用平台接口
function peek() {
    return wx.getStorageSync('save');
}
