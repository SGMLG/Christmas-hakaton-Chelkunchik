import type * as THREE from 'three';
import type { BoardRaycaster } from '../render/BoardRaycaster.ts';
import type { SimCommand } from '../sim/types.ts';

export class BoardPointerInput {
  private activePointerId: number | null = null;
  private hoverCell: { col: number; row: number } | null = null;
  private pendingDrop: { id: number; startX: number; startY: number; colF: number; rowF: number; inside: boolean } | null = null;
  private blocked = false;
  private disposed = false;

  private readonly onPointerDownBound: (ev: PointerEvent) => void;
  private readonly onPointerMoveBound: (ev: PointerEvent) => void;
  private readonly onPointerUpBound: (ev: PointerEvent) => void;
  private readonly onPointerCancelBound: (ev: PointerEvent) => void;

  constructor(
    private readonly canvas: HTMLCanvasElement,
    private readonly raycaster: BoardRaycaster,
    private readonly getInteractiveTargets: () => THREE.Object3D[],
    private readonly emitCommand: (cmd: SimCommand) => void
  ) {
    this.onPointerDownBound = (ev) => this.handlePointerDown(ev);
    this.onPointerMoveBound = (ev) => this.handlePointerMove(ev);
    this.onPointerUpBound = (ev) => this.handlePointerUp(ev);
    this.onPointerCancelBound = (ev) => this.handlePointerCancel(ev);

    canvas.addEventListener('pointerdown', this.onPointerDownBound);
    canvas.addEventListener('pointermove', this.onPointerMoveBound);
    canvas.addEventListener('pointerup', this.onPointerUpBound);
    canvas.addEventListener('pointercancel', this.onPointerCancelBound);
    canvas.addEventListener('lostpointercapture', this.onPointerCancelBound);
  }

  setBlocked(blocked: boolean): void {
    this.blocked = blocked;
    if (blocked) {
      this.activePointerId = null;
      this.pendingDrop = null;
      this.hoverCell = null;
      this.emitCommand({ type: 'cancel_drag' });
    }
  }

  getHoverCell(): { col: number; row: number } | null {
    return this.hoverCell;
  }

  private resolveInteractiveHit(ev: PointerEvent, rect: DOMRect): { kind: string; id?: number } | null {
    const obj = this.raycaster.raycastObjects(ev.clientX, ev.clientY, rect, this.getInteractiveTargets());
    let cur: THREE.Object3D | null = obj;
    while (cur) {
      if (typeof cur.userData?.kind === 'string') {
        return { kind: cur.userData.kind, id: cur.userData.id as number | undefined };
      }
      cur = cur.parent;
    }
    return null;
  }

  private handlePointerDown(ev: PointerEvent): void {
    if (this.disposed || this.blocked) return;
    if (ev.pointerType === 'mouse' && ev.button !== 0) return;

    const rect = this.canvas.getBoundingClientRect();
    const interactive = this.resolveInteractiveHit(ev, rect);
    if (interactive?.kind === 'terrikon') {
      this.emitCommand({ type: 'activate_secret' });
      return;
    }

    const hit = this.raycaster.raycastBoard(ev.clientX, ev.clientY, rect);
    if (interactive?.kind === 'drop' && typeof interactive.id === 'number') {
      this.activePointerId = ev.pointerId;
      try {
        this.canvas.setPointerCapture(ev.pointerId);
      } catch {
        // Synthetic pointer events in tests may omit pointer capture support
      }
      this.pendingDrop = {
        id: interactive.id,
        startX: ev.clientX,
        startY: ev.clientY,
        colF: hit?.colF ?? 0,
        rowF: hit?.rowF ?? 0,
        inside: Boolean(hit?.inside),
      };
      return;
    }

    if (!hit || !hit.inside) return;

    this.activePointerId = ev.pointerId;
    try {
      this.canvas.setPointerCapture(ev.pointerId);
    } catch {
      // Synthetic pointer events in tests may omit pointer capture support
    }

    this.hoverCell = { col: Math.floor(hit.colF), row: Math.floor(hit.rowF) };
    this.emitCommand({ type: 'pointer_down', colF: hit.colF, rowF: hit.rowF });
  }

  private handlePointerMove(ev: PointerEvent): void {
    if (this.disposed || this.blocked) return;
    const rect = this.canvas.getBoundingClientRect();
    const hit = this.raycaster.raycastBoard(ev.clientX, ev.clientY, rect);

    if (hit && hit.inside) {
      this.hoverCell = { col: Math.floor(hit.colF), row: Math.floor(hit.rowF) };
    } else if (this.activePointerId === null) {
      this.hoverCell = null;
    }

    if (this.activePointerId === ev.pointerId && this.pendingDrop) {
      const movedPx = Math.hypot(ev.clientX - this.pendingDrop.startX, ev.clientY - this.pendingDrop.startY);
      if (movedPx <= 10) return;
      const pending = this.pendingDrop;
      this.pendingDrop = null;
      if (pending.inside) {
        this.hoverCell = { col: Math.floor(pending.colF), row: Math.floor(pending.rowF) };
        this.emitCommand({ type: 'pointer_down', colF: pending.colF, rowF: pending.rowF });
      }
    }

    if (this.activePointerId === ev.pointerId && hit) {
      this.emitCommand({ type: 'pointer_move', colF: hit.colF, rowF: hit.rowF });
    }
  }

  private handlePointerUp(ev: PointerEvent): void {
    if (this.disposed) return;
    if (this.activePointerId !== ev.pointerId) return;
    this.activePointerId = null;

    if (this.canvas.hasPointerCapture?.(ev.pointerId)) {
      try {
        this.canvas.releasePointerCapture(ev.pointerId);
      } catch {
        // Safe ignore
      }
    }

    if (this.pendingDrop) {
      const dropId = this.pendingDrop.id;
      this.pendingDrop = null;
      this.emitCommand({ type: 'collect_drop', id: dropId });
      return;
    }

    const rect = this.canvas.getBoundingClientRect();
    const hit = this.raycaster.raycastBoard(ev.clientX, ev.clientY, rect);
    if (hit) {
      this.emitCommand({ type: 'pointer_up', colF: hit.colF, rowF: hit.rowF });
    } else {
      this.emitCommand({ type: 'cancel_drag' });
    }
  }

  private handlePointerCancel(ev: PointerEvent): void {
    if (this.activePointerId !== ev.pointerId) return;
    this.activePointerId = null;
    this.pendingDrop = null;
    this.hoverCell = null;
    this.emitCommand({ type: 'cancel_drag' });
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.canvas.removeEventListener('pointerdown', this.onPointerDownBound);
    this.canvas.removeEventListener('pointermove', this.onPointerMoveBound);
    this.canvas.removeEventListener('pointerup', this.onPointerUpBound);
    this.canvas.removeEventListener('pointercancel', this.onPointerCancelBound);
    this.canvas.removeEventListener('lostpointercapture', this.onPointerCancelBound);
  }
}
