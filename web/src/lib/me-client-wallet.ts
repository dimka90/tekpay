'use client';

/**
 * 100% Browser-Side Self-Custodial ME Network Mainnet (Cosmos `me-chain`) Wallet
 *
 * - Generates, stores, exports, and imports secp256k1 private keys locally in the browser.
 * - Signs `/cosmos.bank.v1beta1.MsgSend` and `/metaearth.gravity.v1.MsgSendToExternal`
 *   using Cosmos SIGN_MODE_DIRECT entirely client-side.
 * - TekPay's server NEVER sees or stores the user's private key.
 */

import { getAddress, type Hex } from 'viem';
import { privateKeyToAccount, sign } from 'viem/accounts';
import { hexToMeBech32 } from '@/lib/me-bridge';

const STORAGE_PREFIX = 'tekpay_self_custody_me_key_v1:';
const ME_COSMOS_CHAIN_ID = 'me-chain';
const ME_SEND_GAS_FEE_UMEC = '10500'; // 0.000105 MEC (umec has 8 decimals; ME Pass pays 10,170 umec)
const ME_BRIDGE_GAS_FEE_UMEC = '11000'; // 0.000110 MEC (500k gas)

// ---------------------------------------------------------------------------
// Pure-JS RIPEMD-160 (verified bit-exact against OpenSSL/Node crypto)
// ---------------------------------------------------------------------------

function rotl(x: number, n: number): number {
  return ((x << n) | (x >>> (32 - n))) >>> 0;
}

const RL = [
  0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15,
  7, 4, 13, 1, 10, 6, 15, 3, 12, 0, 9, 5, 2, 14, 11, 8,
  3, 10, 14, 4, 9, 15, 8, 1, 2, 7, 0, 6, 13, 11, 5, 12,
  1, 9, 11, 10, 0, 8, 12, 4, 13, 3, 7, 15, 14, 5, 6, 2,
  4, 0, 5, 9, 7, 12, 2, 10, 14, 1, 3, 8, 11, 6, 15, 13,
];
const RR = [
  5, 14, 7, 0, 9, 2, 11, 4, 13, 6, 15, 8, 1, 10, 3, 12,
  6, 11, 3, 7, 0, 13, 5, 10, 14, 15, 8, 12, 4, 9, 1, 2,
  15, 5, 1, 3, 7, 14, 6, 9, 11, 8, 12, 2, 10, 0, 4, 13,
  8, 6, 4, 1, 3, 11, 15, 0, 5, 12, 2, 13, 9, 7, 10, 14,
  12, 15, 10, 4, 1, 5, 8, 7, 6, 2, 13, 14, 0, 3, 9, 11,
];
const SL = [
  11, 14, 15, 12, 5, 8, 7, 9, 11, 13, 14, 15, 6, 7, 9, 8,
  7, 6, 8, 13, 11, 9, 7, 15, 7, 12, 15, 9, 11, 7, 13, 12,
  11, 13, 6, 7, 14, 9, 13, 15, 14, 8, 13, 6, 5, 12, 7, 5,
  11, 12, 14, 15, 14, 15, 9, 8, 9, 14, 5, 6, 8, 6, 5, 12,
  9, 15, 5, 11, 6, 8, 13, 12, 5, 12, 13, 14, 11, 8, 5, 6,
];
const SR = [
  8, 9, 9, 11, 13, 15, 15, 5, 7, 7, 8, 11, 14, 14, 12, 6,
  9, 13, 15, 7, 12, 8, 9, 11, 7, 7, 12, 7, 6, 15, 13, 11,
  9, 7, 15, 11, 8, 6, 6, 14, 12, 13, 5, 14, 13, 13, 7, 5,
  15, 5, 8, 11, 14, 14, 6, 14, 6, 9, 12, 9, 12, 5, 15, 8,
  8, 5, 12, 9, 12, 5, 14, 6, 8, 13, 6, 5, 15, 13, 11, 11,
];

function ripemd160(msg: Uint8Array): Uint8Array {
  const bitLen = msg.length * 8;
  const padLen = ((55 - (msg.length % 64)) + 64) % 64;
  const padded = new Uint8Array(msg.length + 1 + padLen + 8);
  padded.set(msg);
  padded[msg.length] = 0x80;
  const view = new DataView(padded.buffer);
  view.setUint32(padded.length - 8, bitLen >>> 0, true);
  view.setUint32(padded.length - 4, Math.floor(bitLen / 0x100000000), true);

  let h0 = 0x67452301;
  let h1 = 0xefcdab89;
  let h2 = 0x98badcfe;
  let h3 = 0x10325476;
  let h4 = 0xc3d2e1f0;

  const x = new Uint32Array(16);
  for (let offset = 0; offset < padded.length; offset += 64) {
    for (let i = 0; i < 16; i++) {
      x[i] = view.getUint32(offset + i * 4, true);
    }

    let al = h0, bl = h1, cl = h2, dl = h3, el = h4;
    let ar = h0, br = h1, cr = h2, dr = h3, er = h4;

    for (let j = 0; j < 80; j++) {
      let f: number, k: number;
      if (j < 16) { f = bl ^ cl ^ dl; k = 0x00000000; }
      else if (j < 32) { f = (bl & cl) | (~bl & dl); k = 0x5a827999; }
      else if (j < 48) { f = (bl | ~cl) ^ dl; k = 0x6ed9eba1; }
      else if (j < 64) { f = (bl & dl) | (cl & ~dl); k = 0x8f1bbcdc; }
      else { f = bl ^ (cl | ~dl); k = 0xa953fd4e; }
      const tl = (rotl((al + f + x[RL[j]] + k) >>> 0, SL[j]) + el) >>> 0;
      al = el; el = dl; dl = rotl(cl, 10); cl = bl; bl = tl;

      let fr: number, kr: number;
      if (j < 16) { fr = br ^ (cr | ~dr); kr = 0x50a28be6; }
      else if (j < 32) { fr = (br & dr) | (cr & ~dr); kr = 0x5c4dd124; }
      else if (j < 48) { fr = (br | ~cr) ^ dr; kr = 0x6d703ef3; }
      else if (j < 64) { fr = (br & cr) | (~br & dr); kr = 0x7a6d76e9; }
      else { fr = br ^ cr ^ dr; kr = 0x00000000; }
      const tr = (rotl((ar + fr + x[RR[j]] + kr) >>> 0, SR[j]) + er) >>> 0;
      ar = er; er = dr; dr = rotl(cr, 10); cr = br; br = tr;
    }

    const t = (h1 + cl + dr) >>> 0;
    h1 = (h2 + dl + er) >>> 0;
    h2 = (h3 + el + ar) >>> 0;
    h3 = (h4 + al + br) >>> 0;
    h4 = (h0 + bl + cr) >>> 0;
    h0 = t;
  }

  const out = new Uint8Array(20);
  const outView = new DataView(out.buffer);
  outView.setUint32(0, h0, true);
  outView.setUint32(4, h1, true);
  outView.setUint32(8, h2, true);
  outView.setUint32(12, h3, true);
  outView.setUint32(16, h4, true);
  return out;
}

async function sha256Bytes(data: Uint8Array): Promise<Uint8Array> {
  const buf = data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength) as ArrayBuffer;
  const hash = await globalThis.crypto.subtle.digest('SHA-256', buf);
  return new Uint8Array(hash);
}

function hexToBytes(hex: string): Uint8Array {
  const clean = hex.startsWith('0x') ? hex.slice(2) : hex;
  const out = new Uint8Array(clean.length / 2);
  for (let i = 0; i < out.length; i++) {
    out[i] = parseInt(clean.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

function bytesToBase64(bytes: Uint8Array): string {
  let bin = '';
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return btoa(bin);
}

function concatBytes(...chunks: Uint8Array[]): Uint8Array {
  const total = chunks.reduce((s, c) => s + c.length, 0);
  const out = new Uint8Array(total);
  let off = 0;
  for (const c of chunks) {
    out.set(c, off);
    off += c.length;
  }
  return out;
}

// ---------------------------------------------------------------------------
// Minimal Cosmos Protobuf Wire Encoder (Browser Uint8Array)
// ---------------------------------------------------------------------------

function encodeVarint(value: bigint | number): Uint8Array {
  let n = typeof value === 'bigint' ? value : BigInt(value);
  const bytes: number[] = [];
  while (n >= 0x80n) {
    bytes.push(Number((n & 0x7fn) | 0x80n));
    n >>= 7n;
  }
  bytes.push(Number(n));
  return new Uint8Array(bytes);
}

const encodeTag = (f: number, w: 0 | 2) => encodeVarint((f << 3) | w);
const encodeBytes = (f: number, d: Uint8Array) =>
  d.length ? concatBytes(encodeTag(f, 2), encodeVarint(d.length), d) : new Uint8Array(0);
const encodeString = (f: number, s: string) =>
  s ? encodeBytes(f, new TextEncoder().encode(s)) : new Uint8Array(0);
const encodeUint64 = (f: number, v: bigint | number) => {
  const n = typeof v === 'bigint' ? v : BigInt(v);
  return n === 0n ? new Uint8Array(0) : concatBytes(encodeTag(f, 0), encodeVarint(n));
};
const encodeCoin = (denom: string, amount: string) =>
  concatBytes(encodeString(1, denom), encodeString(2, amount));
const encodeAny = (typeUrl: string, value: Uint8Array) =>
  concatBytes(encodeString(1, typeUrl), encodeBytes(2, value));

export interface ClientMeWallet {
  privateKey: Hex;
  compressedPubKey: Uint8Array;
  meAddress: string;
  evmAddress: string;
}

export async function deriveClientMeWallet(privateKey: Hex): Promise<ClientMeWallet> {
  const normalized = (privateKey.startsWith('0x') ? privateKey : `0x${privateKey}`) as Hex;
  if (!/^0x[0-9a-fA-F]{64}$/.test(normalized)) {
    throw new Error('Private key must be a 64-character hex string (0x…).');
  }
  const acct = privateKeyToAccount(normalized);
  const pubHex = acct.publicKey.slice(2);
  const x = hexToBytes(pubHex.slice(2, 66));
  const yLast = parseInt(pubHex.slice(128, 130), 16);
  const compressedPubKey = concatBytes(new Uint8Array([yLast % 2 === 0 ? 0x02 : 0x03]), x);
  const sha = await sha256Bytes(compressedPubKey);
  const hash20 = ripemd160(sha);
  const meAddress = hexToMeBech32(`0x${bytesToHex(hash20)}`);
  if (!meAddress) throw new Error('Could not derive ME Network bech32 address.');
  return {
    privateKey: normalized,
    compressedPubKey,
    meAddress,
    evmAddress: acct.address,
  };
}

function getStorageKey(accountScope: string): string {
  return `${STORAGE_PREFIX}${accountScope.trim().toLowerCase()}`;
}

export async function loadOrCreateBrowserMeWallet(
  accountScope: string
): Promise<ClientMeWallet> {
  const keyName = getStorageKey(accountScope);
  const existing = typeof window !== 'undefined' ? window.localStorage.getItem(keyName) : null;
  if (existing && /^0x[0-9a-fA-F]{64}$/.test(existing)) {
    return deriveClientMeWallet(existing as Hex);
  }
  const rand = new Uint8Array(32);
  globalThis.crypto.getRandomValues(rand);
  const freshKey = `0x${bytesToHex(rand)}` as Hex;
  if (typeof window !== 'undefined') {
    window.localStorage.setItem(keyName, freshKey);
  }
  return deriveClientMeWallet(freshKey);
}

export async function importBrowserMeWallet(
  accountScope: string,
  privateKeyInput: string
): Promise<ClientMeWallet> {
  const cleaned = privateKeyInput.trim();
  const hex = (cleaned.startsWith('0x') ? cleaned : `0x${cleaned}`) as Hex;
  const derived = await deriveClientMeWallet(hex);
  if (typeof window !== 'undefined') {
    window.localStorage.setItem(getStorageKey(accountScope), derived.privateKey);
  }
  return derived;
}

export function getBrowserMePrivateKey(accountScope: string): Hex | null {
  if (typeof window === 'undefined') return null;
  const v = window.localStorage.getItem(getStorageKey(accountScope));
  return v && /^0x[0-9a-fA-F]{64}$/.test(v) ? (v as Hex) : null;
}

async function signCosmosMsgInBrowser(params: {
  wallet: ClientMeWallet;
  msgAny: Uint8Array;
  accountNumber: bigint;
  sequence: bigint;
  memo: string;
  gasLimit: bigint;
  feeUmec: string;
}): Promise<string> {
  const bodyBytes = concatBytes(
    encodeBytes(1, params.msgAny),
    encodeString(2, params.memo)
  );
  const pubKeyAny = encodeAny(
    '/cosmos.crypto.secp256k1.PubKey',
    encodeBytes(1, params.wallet.compressedPubKey)
  );
  const modeInfo = encodeBytes(1, encodeUint64(1, 1)); // SIGN_MODE_DIRECT
  const signerInfo = concatBytes(
    encodeBytes(1, pubKeyAny),
    encodeBytes(2, modeInfo),
    encodeUint64(3, params.sequence)
  );
  const fee = concatBytes(
    encodeBytes(1, encodeCoin('umec', params.feeUmec)),
    encodeUint64(2, params.gasLimit)
  );
  const authInfoBytes = concatBytes(encodeBytes(1, signerInfo), encodeBytes(2, fee));
  const signDoc = concatBytes(
    encodeBytes(1, bodyBytes),
    encodeBytes(2, authInfoBytes),
    encodeString(3, ME_COSMOS_CHAIN_ID),
    encodeUint64(4, params.accountNumber)
  );

  const digest = await sha256Bytes(signDoc);
  const sig = await sign({
    hash: `0x${bytesToHex(digest)}` as Hex,
    privateKey: params.wallet.privateKey,
  });
  const sig64 = concatBytes(
    hexToBytes(sig.r.slice(2).padStart(64, '0')),
    hexToBytes(sig.s.slice(2).padStart(64, '0'))
  );
  const txRaw = concatBytes(
    encodeBytes(1, bodyBytes),
    encodeBytes(2, authInfoBytes),
    encodeBytes(3, sig64)
  );
  return bytesToBase64(txRaw);
}

export async function signBrowserMsgBankSend(params: {
  wallet: ClientMeWallet;
  toMeAddress: string;
  denom: 'uusdt' | 'umec';
  amountUnits: string;
  accountNumber: bigint;
  sequence: bigint;
  memo?: string;
}): Promise<string> {
  const msgBytes = concatBytes(
    encodeString(1, params.wallet.meAddress),
    encodeString(2, params.toMeAddress),
    encodeBytes(3, encodeCoin(params.denom, params.amountUnits))
  );
  const msgAny = encodeAny('/cosmos.bank.v1beta1.MsgSend', msgBytes);
  return signCosmosMsgInBrowser({
    wallet: params.wallet,
    msgAny,
    accountNumber: params.accountNumber,
    sequence: params.sequence,
    memo: params.memo || 'TekPay ME Network Transfer',
    gasLimit: 200_000n,
    feeUmec: ME_SEND_GAS_FEE_UMEC,
  });
}

export async function signBrowserMsgSendToExternal(params: {
  wallet: ClientMeWallet;
  destBscAddress: string;
  netUsdtUnits: string;
  bridgeFeeUnits: string;
  accountNumber: bigint;
  sequence: bigint;
  memo?: string;
}): Promise<string> {
  const checksumDest = getAddress(params.destBscAddress);
  const msgBytes = concatBytes(
    encodeString(1, params.wallet.meAddress),
    encodeString(2, checksumDest),
    encodeBytes(3, encodeCoin('uusdt', params.netUsdtUnits)),
    encodeBytes(4, encodeCoin('uusdt', params.bridgeFeeUnits)),
    encodeString(5, 'bsc')
  );
  const msgAny = encodeAny('/metaearth.gravity.v1.MsgSendToExternal', msgBytes);
  return signCosmosMsgInBrowser({
    wallet: params.wallet,
    msgAny,
    accountNumber: params.accountNumber,
    sequence: params.sequence,
    memo: params.memo || 'TekPay ME->BSC Cashout',
    gasLimit: 500_000n,
    feeUmec: ME_BRIDGE_GAS_FEE_UMEC,
  });
}
