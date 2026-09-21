/**
 * 纯 JS zip 读写（零依赖）：支持 store(0) / deflate(8)、UTF-8 文件名、CRC 校验。
 * 不处理 zip64（底座包远小于 4GB / 65535 文件）。
 */
import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import { resolveSafe, isSafeRel } from "./util.mjs";

let CRC_TABLE = null;
function crc32(buf) {
  if (!CRC_TABLE) {
    CRC_TABLE = new Uint32Array(256);
    for (let n = 0; n < 256; n++) {
      let c = n;
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      CRC_TABLE[n] = c >>> 0;
    }
  }
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function decodeName(buf, flags) {
  if (flags & 0x800) return buf.toString("utf8");
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(buf);
  } catch {
    return buf.toString("latin1");
  }
}

export function readZip(buf) {
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 22 - 65535); i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) throw new Error("无效 zip：找不到结束目录标记");
  const count = buf.readUInt16LE(eocd + 10);
  const cdOff = buf.readUInt32LE(eocd + 16);
  const entries = [];
  let p = cdOff;
  for (let i = 0; i < count; i++) {
    if (buf.readUInt32LE(p) !== 0x02014b50) throw new Error("无效 zip：中央目录损坏");
    const flags = buf.readUInt16LE(p + 8);
    const method = buf.readUInt16LE(p + 10);
    const crc = buf.readUInt32LE(p + 16);
    const compSize = buf.readUInt32LE(p + 20);
    const uncompSize = buf.readUInt32LE(p + 24);
    const nameLen = buf.readUInt16LE(p + 28);
    const extraLen = buf.readUInt16LE(p + 30);
    const commentLen = buf.readUInt16LE(p + 32);
    const localOff = buf.readUInt32LE(p + 42);
    const name = decodeName(buf.subarray(p + 46, p + 46 + nameLen), flags);
    entries.push({ name, method, flags, crc, compSize, uncompSize, localOff });
    p += 46 + nameLen + extraLen + commentLen;
  }
  return entries;
}

export function extractEntry(buf, entry) {
  if (buf.readUInt32LE(entry.localOff) !== 0x04034b50) {
    throw new Error(`无效 zip：本地头缺失 ${entry.name}`);
  }
  const nameLen = buf.readUInt16LE(entry.localOff + 26);
  const extraLen = buf.readUInt16LE(entry.localOff + 28);
  const dataStart = entry.localOff + 30 + nameLen + extraLen;
  const data = buf.subarray(dataStart, dataStart + entry.compSize);
  let out;
  if (entry.method === 0) out = Buffer.from(data);
  else if (entry.method === 8) out = zlib.inflateRawSync(data);
  else throw new Error(`不支持的压缩方法 ${entry.method}: ${entry.name}`);
  if (out.length !== entry.uncompSize) throw new Error(`解压长度不符: ${entry.name}`);
  if (crc32(out) !== entry.crc) throw new Error(`CRC 校验失败: ${entry.name}`);
  return out;
}

/** 解压整个 zip 到 dir（目录项跳过，路径越界拒绝）。 */
export function extractZipToDir(buf, dir) {
  const entries = readZip(buf);
  for (const e of entries) {
    if (e.name.endsWith("/")) continue;
    const rel = e.name.replace(/\\/g, "/");
    if (!isSafeRel(rel)) throw new Error(`zip 内含不安全路径: ${e.name}`);
    const abs = resolveSafe(dir, rel);
    fs.mkdirSync(path.dirname(abs), { recursive: true });
    fs.writeFileSync(abs, extractEntry(buf, e));
  }
}

/** 写 zip：files = [{ name, data: Buffer|string, store?: boolean }]，store=true 时不压缩（用于已压缩的大文件）。 */
export function writeZip(files) {
  const localParts = [];
  const centralParts = [];
  let off = 0;
  for (const f of files) {
    const name = String(f.name);
    const data = Buffer.isBuffer(f.data) ? f.data : Buffer.from(String(f.data), "utf8");
    const crc = crc32(data);
    const store = f.store === true;
    const comp = store ? data : zlib.deflateRawSync(data, { level: 9 });
    const method = store ? 0 : 8;
    const flags = 0x0800;
    const nameBuf = Buffer.from(name, "utf8");

    const lh = Buffer.alloc(30);
    lh.writeUInt32LE(0x04034b50, 0);
    lh.writeUInt16LE(20, 4);
    lh.writeUInt16LE(flags, 6);
    lh.writeUInt16LE(method, 8);
    lh.writeUInt32LE(crc, 14);
    lh.writeUInt32LE(comp.length, 18);
    lh.writeUInt32LE(data.length, 22);
    lh.writeUInt16LE(nameBuf.length, 26);
    localParts.push(Buffer.concat([lh, nameBuf, comp]));

    const ch = Buffer.alloc(46);
    ch.writeUInt32LE(0x02014b50, 0);
    ch.writeUInt16LE(20, 4);
    ch.writeUInt16LE(20, 6);
    ch.writeUInt16LE(flags, 8);
    ch.writeUInt16LE(method, 10);
    ch.writeUInt32LE(crc, 16);
    ch.writeUInt32LE(comp.length, 20);
    ch.writeUInt32LE(data.length, 24);
    ch.writeUInt16LE(nameBuf.length, 28);
    ch.writeUInt32LE(off, 42);
    centralParts.push(Buffer.concat([ch, nameBuf]));
    off += lh.length + nameBuf.length + comp.length;
  }

  const cd = Buffer.concat(centralParts);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(files.length, 8);
  eocd.writeUInt16LE(files.length, 10);
  eocd.writeUInt32LE(cd.length, 12);
  eocd.writeUInt32LE(off, 16);
  return Buffer.concat([...localParts, cd, eocd]);
}
