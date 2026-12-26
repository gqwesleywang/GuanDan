/**
 * 零依赖 RFC 6455 WebSocket 编解码器（供局域网联机服务使用）。
 */

import { createHash } from 'node:crypto';

const WS_MAGIC = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';

export const WS_OP_CONT = 0x0;
export const WS_OP_TEXT = 0x1;
export const WS_OP_BIN = 0x2;
export const WS_OP_CLOSE = 0x8;
export const WS_OP_PING = 0x9;
export const WS_OP_PONG = 0xa;

export interface WsFrame {
  fin: boolean;
  opcode: number;
  payload: Buffer;
}

export function computeAcceptKey(secWebSocketKey: string): string {
  return createHash('sha1')
    .update(secWebSocketKey.trim() + WS_MAGIC)
    .digest('base64');
}

export function encodeWsFrame(opcode: number, payload: Buffer): Buffer {
  const len = payload.length;
  let header: Buffer;
  if (len < 126) {
    header = Buffer.allocUnsafe(2);
    header[0] = 0x80 | (opcode & 0x0f);
    header[1] = len;
  } else if (len < 65536) {
    header = Buffer.allocUnsafe(4);
    header[0] = 0x80 | (opcode & 0x0f);
    header[1] = 126;
    header.writeUInt16BE(len, 2);
  } else {
    header = Buffer.allocUnsafe(10);
    header[0] = 0x80 | (opcode & 0x0f);
    header[1] = 127;
    header.writeBigUInt64BE(BigInt(len), 2);
  }
  return Buffer.concat([header, payload]);
}

export function encodeTextFrame(text: string): Buffer {
  return encodeWsFrame(WS_OP_TEXT, Buffer.from(text, 'utf8'));
}

export function encodePongFrame(payload: Buffer = Buffer.alloc(0)): Buffer {
  return encodeWsFrame(WS_OP_PONG, payload);
}

export function encodeCloseFrame(code = 1000): Buffer {
  const payload = Buffer.allocUnsafe(2);
  payload.writeUInt16BE(code, 0);
  return encodeWsFrame(WS_OP_CLOSE, payload);
}

export function decodeWsFrames(
  buffer: Buffer,
  maxPayloadBytes = 64 * 1024,
): { frames: WsFrame[]; rest: Buffer } {
  const frames: WsFrame[] = [];
  let offset = 0;

  while (offset + 2 <= buffer.length) {
    const b0 = buffer[offset]!;
    const b1 = buffer[offset + 1]!;
    const fin = (b0 & 0x80) !== 0;
    const opcode = b0 & 0x0f;
    const masked = (b1 & 0x80) !== 0;
    let payloadLen = b1 & 0x7f;
    let cursor = offset + 2;

    if (payloadLen === 126) {
      if (cursor + 2 > buffer.length) break;
      payloadLen = buffer.readUInt16BE(cursor);
      cursor += 2;
    } else if (payloadLen === 127) {
      if (cursor + 8 > buffer.length) break;
      const bigLen = buffer.readBigUInt64BE(cursor);
      if (bigLen > BigInt(maxPayloadBytes)) {
        throw new Error('WebSocket payload exceeds limit');
      }
      payloadLen = Number(bigLen);
      cursor += 8;
    }

    if (payloadLen > maxPayloadBytes) {
      throw new Error('WebSocket payload exceeds limit');
    }

    const maskSize = masked ? 4 : 0;
    if (cursor + maskSize + payloadLen > buffer.length) break;

    let payload: Buffer;
    if (masked) {
      const mask = buffer.subarray(cursor, cursor + 4);
      cursor += 4;
      payload = Buffer.allocUnsafe(payloadLen);
      for (let i = 0; i < payloadLen; i++) {
        payload[i] = buffer[cursor + i]! ^ mask[i & 3]!;
      }
    } else {
      payload = Buffer.from(buffer.subarray(cursor, cursor + payloadLen));
    }

    cursor += payloadLen;
    frames.push({ fin, opcode, payload });
    offset = cursor;
  }

  return {
    frames,
    rest: offset === 0 ? buffer : buffer.subarray(offset),
  };
}
