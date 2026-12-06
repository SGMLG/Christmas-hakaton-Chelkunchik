export type GameAction =
  | 'tower_1'
  | 'tower_2'
  | 'tower_3'
  | 'tower_4'
  | 'buff_kurt'
  | 'buff_baursak'
  | 'buff_tea'
  | 'buff_coal'
  | 'speed_toggle'
  | 'pause'
  | 'cursor_up'
  | 'cursor_down'
  | 'cursor_left'
  | 'cursor_right'
  | 'cursor_build'
  | 'cursor_bowl';

const CODE_TO_ACTION: Record<string, GameAction> = {
  Digit1: 'tower_1',
  Digit2: 'tower_2',
  Digit3: 'tower_3',
  Digit4: 'tower_4',
  Numpad1: 'tower_1',
  Numpad2: 'tower_2',
  Numpad3: 'tower_3',
  Numpad4: 'tower_4',
  KeyQ: 'buff_kurt',
  KeyW: 'buff_baursak',
  KeyE: 'buff_tea',
  KeyR: 'buff_coal',
  KeyF: 'speed_toggle',
  KeyP: 'pause',
  Escape: 'pause',
  ArrowUp: 'cursor_up',
  ArrowDown: 'cursor_down',
  ArrowLeft: 'cursor_left',
  ArrowRight: 'cursor_right',
  Enter: 'cursor_build',
  Space: 'cursor_bowl',
};

export class ActionInput {
  private bufferWindowSec = 0.16;
  private bufferedAt = new Map<GameAction, number>();
  private clockSec = 0;
  private modalBlocked = false;
  private onWindowKeyDown: (ev: KeyboardEvent) => void;

  constructor() {
    this.onWindowKeyDown = (ev: KeyboardEvent) => {
      const target = ev.target as HTMLElement | null;
      const tag = target?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target?.isContentEditable) {
        return;
      }
      if (this.modalBlocked && ev.code !== 'Escape') {
        return;
      }
      if (tag === 'BUTTON' && (ev.code === 'Enter' || ev.code === 'Space')) {
        return;
      }
      if (ev.repeat) return;

      const action = CODE_TO_ACTION[ev.code];
      if (!action) return;
      if (ev.code === 'Space' || ev.code.startsWith('Arrow')) {
        ev.preventDefault();
      }
      this.bufferedAt.set(action, this.clockSec);
    };

    if (typeof window !== 'undefined') {
      window.addEventListener('keydown', this.onWindowKeyDown);
    }
  }

  setModalBlocked(blocked: boolean): void {
    this.modalBlocked = blocked;
    if (blocked) {
      this.bufferedAt.clear();
    }
  }

  advanceClock(simDtSec: number): void {
    this.clockSec += simDtSec;
  }

  consume(action: GameAction): boolean {
    const pressedTime = this.bufferedAt.get(action);
    if (pressedTime === undefined) return false;
    if (this.clockSec - pressedTime > this.bufferWindowSec) {
      this.bufferedAt.delete(action);
      return false;
    }
    this.bufferedAt.delete(action);
    return true;
  }

  clear(): void {
    this.bufferedAt.clear();
  }

  destroy(): void {
    if (typeof window !== 'undefined') {
      window.removeEventListener('keydown', this.onWindowKeyDown);
    }
    this.bufferedAt.clear();
  }
}
