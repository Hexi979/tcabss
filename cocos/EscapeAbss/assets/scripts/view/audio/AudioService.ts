/**
 * AudioService：3 条 BGM + 12 条 SFX，统一从 resources/audio 取。
 * BGM 单实例且同名不重播；SFX 用 playOneShot，不打断 BGM。
 */
import { AudioClip, AudioSource, director, Node, resources } from 'cc';

const BGM = new Set(['bgm_title', 'bgm_map', 'bgm_battle']);

export class AudioService {
  private static bgmSource: AudioSource | null = null;
  private static sfxSource: AudioSource | null = null;
  private static currentBgm = '';
  private static readonly clips = new Map<string, AudioClip | null>();

  static init(): void {
    if (this.bgmSource && this.bgmSource.node.isValid) return;
    const host = new Node('AudioService');
    director.getScene()?.addChild(host);
    host.addComponent(AudioSource);
    const bgmNode = new Node('Bgm');
    host.addChild(bgmNode);
    this.bgmSource = bgmNode.addComponent(AudioSource);
    this.bgmSource.loop = true;
    this.bgmSource.volume = 0.55;
    const sfxNode = new Node('Sfx');
    host.addChild(sfxNode);
    this.sfxSource = sfxNode.addComponent(AudioSource);
    this.sfxSource.volume = 0.9;
  }

  static clip(name: string): Promise<AudioClip | null> {
    if (this.clips.has(name)) return Promise.resolve(this.clips.get(name) ?? null);
    const folder = BGM.has(name) ? 'bgm' : 'sfx';
    return new Promise((resolve) => {
      resources.load(`audio/${folder}/${name}`, AudioClip, (err, clip) => {
        const value = err ? null : clip;
        this.clips.set(name, value);
        if (err) console.warn(`[audio] 缺音频 ${name}：${err.message}`);
        resolve(value);
      });
    });
  }

  static async playBgm(name: string): Promise<void> {
    this.init();
    if (!this.bgmSource) return;
    if (this.currentBgm === name) return;
    const clip = await this.clip(name);
    if (!clip || !this.bgmSource) return;
    this.currentBgm = name;
    this.bgmSource.stop();
    this.bgmSource.clip = clip;
    this.bgmSource.loop = true;
    this.bgmSource.play();
    console.log(`[audio] BGM ${name}`);
  }

  static async sfx(name: string): Promise<void> {
    this.init();
    if (!this.sfxSource) return;
    const clip = await this.clip(name);
    if (!clip) return;
    console.log(`[audio] SFX ${name}`);
    this.sfxSource.playOneShot(clip, 0.9);
  }

  static stopBgm(): void {
    this.currentBgm = '';
    this.bgmSource?.stop();
  }

  static async preloadAll(): Promise<number> {
    const names = [
      'bgm_title', 'bgm_map', 'bgm_battle',
      'sfx_attack', 'sfx_block', 'sfx_buff', 'sfx_card_draw', 'sfx_card_play',
      'sfx_defeat', 'sfx_energy', 'sfx_hurt', 'sfx_node', 'sfx_reward',
      'sfx_ui_click', 'sfx_victory',
    ];
    const all = await Promise.all(names.map((n) => this.clip(n)));
    return all.filter(Boolean).length;
  }
}
