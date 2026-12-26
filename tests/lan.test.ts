import { describe, expect, it } from 'vitest';
import { RoomManager } from '../src/server/roomManager.ts';
import type { ClientConnection } from '../src/server/roomManager.ts';
import { decodeWsFrames, encodeTextFrame } from '../src/server/wsCodec.ts';
import type { RoomSnapshot, ServerMsg } from '../src/shared/lanProtocol.ts';

function makeMockClient(): {
  conn: ClientConnection;
  msgs: ServerMsg[];
  latestSnapshot: () => RoomSnapshot | null;
} {
  const msgs: ServerMsg[] = [];
  const conn: ClientConnection = {
    send(msg) {
      msgs.push(msg);
    },
    close() {
      /* noop */
    },
  };
  return {
    conn,
    msgs,
    latestSnapshot() {
      for (let i = msgs.length - 1; i >= 0; i--) {
        const m = msgs[i]!;
        if (m.type === 'ROOM_STATE') return m.snapshot;
      }
      return null;
    },
  };
}

describe('局域网联机房间与 WebSocket 帧编解码', () => {
  it('创建房间、加入选座、开局脱敏（隐藏他家手牌与种子）与断线重连', () => {
    const mgr = new RoomManager({ allowClientSeed: true, humanTimeoutMs: 60_000 });
    const host = makeMockClient();
    const guest = makeMockClient();

    mgr.registerClient(host.conn);
    mgr.registerClient(guest.conn);

    mgr.handleMessage(host.conn, {
      type: 'CREATE_ROOM',
      playerName: '房主甲',
      matchMode: 'fastFour',
    });
    const hostSnap1 = host.latestSnapshot()!;
    expect(hostSnap1.phase).toBe('lobby');
    expect(hostSnap1.mySeat).toBe(0);

    // 访客加入默认坐对家(2)
    mgr.handleMessage(guest.conn, {
      type: 'JOIN_ROOM',
      code: hostSnap1.code,
      playerName: '搭档乙',
    });
    expect(guest.latestSnapshot()!.mySeat).toBe(2);

    // 访客换座到对手位(1)，再准备
    mgr.handleMessage(guest.conn, { type: 'SWITCH_SEAT', seat: 1 });
    expect(guest.latestSnapshot()!.mySeat).toBe(1);
    mgr.handleMessage(guest.conn, { type: 'SET_READY', ready: true });

    // 房主开局（验证不会重复广播 ROOM_STATE）
    const beforeStartCount = host.msgs.filter((m) => m.type === 'ROOM_STATE').length;
    mgr.handleMessage(host.conn, { type: 'START_GAME', seed: 12345 });
    const afterStartCount = host.msgs.filter((m) => m.type === 'ROOM_STATE').length;
    expect(afterStartCount - beforeStartCount).toBe(1);
    const sHost = host.latestSnapshot()!;
    const sGuest = guest.latestSnapshot()!;
    expect(sHost.phase).toBe('playing');
    expect(sHost.game!.seed).toBe(0);
    // 自己手牌全为真实正数 CardId，对手手牌全为负占位符但长度仍为 27
    expect(sHost.game!.hands[0].every((id) => id >= 0)).toBe(true);
    expect(sHost.game!.hands[1].every((id) => id < 0)).toBe(true);
    expect(sHost.game!.hands[1]).toHaveLength(27);
    expect(sGuest.game!.hands[1].every((id) => id >= 0)).toBe(true);
    expect(sGuest.game!.hands[0].every((id) => id < 0)).toBe(true);

    // 断线后凭 token 重连恢复原座位
    const savedRoomId = sGuest.roomId;
    const savedToken = sGuest.token;
    mgr.unregisterClient(guest.conn);

    const guest2 = makeMockClient();
    mgr.registerClient(guest2.conn);
    mgr.handleMessage(guest2.conn, { type: 'RECONNECT', roomId: savedRoomId, token: savedToken });
    expect(guest2.latestSnapshot()!.mySeat).toBe(1);
    expect(guest2.latestSnapshot()!.seats[1].connected).toBe(true);

    mgr.dispose();
  });

  it('wsCodec 文本帧编解码与粘包拆分', () => {
    const f1 = encodeTextFrame('{"type":"LIST_ROOMS"}');
    const f2 = encodeTextFrame('{"type":"LEAVE_ROOM"}');
    const combined = Buffer.concat([f1, f2]);
    const { frames, rest } = decodeWsFrames(combined);
    expect(frames).toHaveLength(2);
    expect(frames[0]!.payload.toString('utf8')).toBe('{"type":"LIST_ROOMS"}');
    expect(frames[1]!.payload.toString('utf8')).toBe('{"type":"LEAVE_ROOM"}');
    expect(rest.length).toBe(0);
  });
});
