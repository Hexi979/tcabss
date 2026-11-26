"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.mode = mode;
// 故意违规：app 从 platform 入口装配
const platform_1 = require("../platform");
function mode() {
    return (0, platform_1.createPlatform)().mode;
}
