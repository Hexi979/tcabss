/**
 * 压缩预设（T11）：唯一来源，图集与贴图都按这里校验。
 * 说明：Cocos 侧没有开放按平台批量写 compressSettings 的稳定字段，
 * 因此本项目把「压缩预设」落在自动图集的 format/quality 上，并在构建报告里
 * 列出未进图集的大图，作为后续压缩的输入清单。
 */
export const COMPRESS_PRESET = {
  platform: 'wechatgame',
  atlas: {
    format: 'png',
    quality: 80,
    padding: 2,
    powerOfTwo: true,
    removeTextureInBundle: true,
    removeImageInBundle: true,
    filterUnused: false,
  },
  /**
   * 贴图压缩开关。实测 3.8.8 对 wechatgame 会把同一张图同时输出 png/jpg/pkm/pvr，
   * 包体直接翻三倍（20.3 MB → 33 MB），因此当前关闭压缩，只出 PNG。
   */
  textureCompress: false,
  /** 单张未进图集的贴图上限，超出仅告警（卡片与背景必须保持清晰） */
  looseTextureWarnKb: 512,
};
