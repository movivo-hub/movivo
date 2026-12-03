import { Injectable, type MessageEvent, type OnModuleDestroy } from '@nestjs/common';
import { defer, finalize, interval, map, merge, Observable, Subject, takeUntil, timer } from 'rxjs';

export type ConversationEvent =
  | {
      type: 'conversation.message';
      studentId: string;
      direction: 'INBOUND' | 'OUTBOUND';
      at: string;
      messageId?: string;
    }
  | { type: 'conversation.attendance'; studentId: string; aiPaused: boolean }
  | { type: 'conversation.read'; studentId: string; unreadCount: number };

@Injectable()
export class ConversationEventsService implements OnModuleDestroy {
  private readonly events = new Subject<ConversationEvent>();
  private connections = 0;

  emitMessage(studentId: string, direction: 'INBOUND' | 'OUTBOUND', messageId?: string): void {
    this.events.next({
      type: 'conversation.message',
      studentId,
      direction,
      at: new Date().toISOString(),
      ...(messageId ? { messageId } : {}),
    });
  }

  emitAttendance(studentId: string, aiPaused: boolean): void {
    this.events.next({ type: 'conversation.attendance', studentId, aiPaused });
  }

  emitRead(studentId: string, unreadCount: number): void {
    this.events.next({ type: 'conversation.read', studentId, unreadCount });
  }

  stream(): Observable<MessageEvent> {
    return defer(() => {
      this.connections += 1;
      const updates = this.events.pipe(
        map(({ type, ...data }) => ({ type, data }) satisfies MessageEvent),
      );
      const heartbeat = interval(25_000).pipe(map(() => ({ type: 'heartbeat', data: {} })));
      return merge(updates, heartbeat).pipe(
        takeUntil(timer(5 * 60_000)),
        finalize(() => (this.connections -= 1)),
      );
    });
  }

  activeConnections(): number {
    return this.connections;
  }

  onModuleDestroy(): void {
    this.events.complete();
  }
}
