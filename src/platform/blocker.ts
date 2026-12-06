// Study Mode blocker boundary.
//
// A browser cannot kill processes or rewrite the hosts file, and it must not
// pretend to. This module defines the contract the UI talks to, ships a
// browser implementation that reports honestly that it cannot block, and leaves
// the Tauri implementation to the Rust side (see docs/tauri-roadmap.md for the
// reference implementation sketch).

export type BlockKind = 'app' | 'domain';

export interface BlockTarget {
  id: string;
  label: string;
  kind: BlockKind;
}

export interface BlockerCapabilities {
  processBlock: boolean;
  networkBlock: boolean;
  /** True when the shell can restore hosts/network state after a crash. */
  crashRecovery: boolean;
}

export interface BlockerReport {
  active: boolean;
  blocked: BlockTarget[];
  failed: { target: BlockTarget; reason: string }[];
  note: string;
}

export interface BlockerBridge {
  readonly kind: 'browser' | 'tauri';
  capabilities(): BlockerCapabilities;
  activate(targets: BlockTarget[]): Promise<BlockerReport>;
  deactivate(): Promise<BlockerReport>;
  /** Called every 15s while Study Mode runs; a missed beat triggers recovery. */
  heartbeat(): Promise<void>;
  isActive(): Promise<boolean>;
}

export const DEFAULT_APP_TARGETS: BlockTarget[] = [
  { id: 'chrome', label: 'Google Chrome', kind: 'app' },
  { id: 'msedge', label: 'Microsoft Edge', kind: 'app' },
  { id: 'firefox', label: 'Mozilla Firefox', kind: 'app' },
  { id: 'discord', label: 'Discord', kind: 'app' },
  { id: 'steam', label: 'Steam', kind: 'app' },
  { id: 'vlc', label: 'VLC', kind: 'app' },
  { id: 'instagram', label: 'Instagram', kind: 'domain' },
  { id: 'youtube', label: 'YouTube', kind: 'domain' },
  { id: 'reddit', label: 'Reddit', kind: 'domain' },
];

export const DEFAULT_WHITELIST: string[] = [
  'localhost',
  '127.0.0.1',
  'generativelanguage.googleapis.com',
];

/** Browser build: no process or network control is possible. Never lies about it. */
export const browserBlocker: BlockerBridge = {
  kind: 'browser',
  capabilities: () => ({ processBlock: false, networkBlock: false, crashRecovery: false }),
  async activate(targets) {
    return {
      active: false,
      blocked: [],
      failed: targets.map((target) => ({
        target,
        reason: 'Browser builds cannot control processes or the network.',
      })),
      note: 'In-app lockdown only. The timer, commitment lock and threat logging are enforced by this page; closing the tab is not blocked.',
    };
  },
  async deactivate() {
    return { active: false, blocked: [], failed: [], note: 'Nothing to release.' };
  },
  async heartbeat() {
    /* no-op */
  },
  async isActive() {
    return false;
  },
};

let bridge: BlockerBridge = browserBlocker;

export function getBlocker(): BlockerBridge {
  return bridge;
}

/** Called by the Tauri bootstrap (src-tauri/src/blocker.rs -> invoke) once it exists. */
export function registerBlocker(next: BlockerBridge): void {
  bridge = next;
}

/** Human-readable summary for the Study Mode panel. */
export function describeCapabilities(caps: BlockerCapabilities): string {
  if (caps.processBlock && caps.networkBlock) {
    return 'Process and network blocking active, with crash recovery.';
  }
  if (caps.processBlock) return 'Process blocking active. Network blocking unavailable on this platform.';
  return 'Content lockdown only: no OS-level blocking in this build.';
}
