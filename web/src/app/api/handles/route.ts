import { NextRequest, NextResponse } from 'next/server';
import {
  findHandleByWallet,
  findHandleRecord,
  listPublicMerchantHandles,
  sanitizePublicHandle,
  searchPublicHandles,
  upsertHandleRecord,
} from '@/lib/handles';
import { verifyMeIdOnHub } from '@/lib/me-hub-verify';
import { readSessionFromRequest } from '@/lib/session';

export const dynamic = 'force-dynamic';

/**
 * TekPay `@handle` Directory bound to authenticated wallets & verified ME IDs.
 * - GET /api/handles                -> official merchant/seeded handles only (no user scraping)
 * - GET /api/handles?q=@dimka       -> exact lookup (sanitized public profile)
 * - GET /api/handles?wallet=0x...   -> find the handle owned by a wallet
 * - POST /api/handles               -> authenticated personal @handle claim bound strictly to session.address
 */
export async function GET(req: NextRequest) {
  const { searchParams } = new URL(req.url);
  const q = (searchParams.get('q') || '').trim();
  const search = (searchParams.get('search') || '').trim();
  const wallet = (searchParams.get('wallet') || '').trim();

  if (search) {
    return NextResponse.json({
      ok: true,
      results: searchPublicHandles(search, 6),
    });
  }

  if (wallet) {
    const match = findHandleByWallet(wallet);
    return NextResponse.json({
      ok: true,
      found: Boolean(match),
      record: match ? sanitizePublicHandle(match) : null,
    });
  }

  if (q) {
    const match = findHandleRecord(q);
    return NextResponse.json({
      ok: true,
      found: Boolean(match),
      record: match ? sanitizePublicHandle(match) : null,
    });
  }

  return NextResponse.json({
    ok: true,
    handles: listPublicMerchantHandles(),
  });
}

export async function POST(req: NextRequest) {
  try {
    // Require authenticated non-guest session so nobody can claim/overwrite handles for arbitrary wallets
    const session = readSessionFromRequest(req);
    if (!session || session.provider === 'guest' || !/^0x[a-fA-F0-9]{40}$/.test(session.address)) {
      return NextResponse.json(
        {
          ok: false,
          error: 'Sign in with Email, Google, or a wallet first to claim your personal @tag.',
        },
        { status: 401 }
      );
    }

    const body = (await req.json()) as {
      handle?: string;
      displayName?: string;
      meAddress?: string;
      meId?: string;
    };

    const rawHandle = (body.handle || '').trim();
    if (!rawHandle) {
      return NextResponse.json(
        {
          ok: false,
          error: 'Enter a handle like @dimka (3–20 lowercase letters/numbers).',
        },
        { status: 400 }
      );
    }

    // Strictly bind personal handle to the authenticated session's own wallet
    const ownerWallet = session.address;
    let meAddress = body.meAddress?.trim() || null;
    let meId = body.meId?.trim() || null;
    let verified = false;
    let verifiedNetwork: 'mainnet' | 'testnet' | 'registry' | null = null;

    // Only mark verified=true when ME Hub cryptographically binds this exact session wallet as the ME ID sub-account
    const hubByWallet = await verifyMeIdOnHub(ownerWallet, 'auto');
    if (hubByWallet.verified && hubByWallet.info) {
      verified = true;
      verifiedNetwork = hubByWallet.network;
      meId = hubByWallet.info.did;
      meAddress = hubByWallet.info.address || meAddress;
    } else if (meAddress || meId) {
      const probe = meAddress || meId || '';
      const hubByMe = await verifyMeIdOnHub(probe, 'auto');
      if (
        hubByMe.verified &&
        hubByMe.info?.subAccount &&
        hubByMe.info.subAccount.toLowerCase() === ownerWallet.toLowerCase()
      ) {
        verified = true;
        verifiedNetwork = hubByMe.network;
        meId = hubByMe.info.did;
        meAddress = hubByMe.info.address || meAddress;
      }
      // If ME Hub's bound sub-account does NOT match session.address, DO NOT mark verified=true
      // (prevents spoofing a victim's public ME ID onto an attacker's wallet).
    }

    const result = upsertHandleRecord({
      handle: rawHandle,
      displayName: body.displayName?.trim() || undefined,
      wallet: ownerWallet,
      meAddress: verified ? meAddress : null,
      meId: verified ? meId : null,
      verified,
      verifiedNetwork,
      ownerWallet,
      allowOverwrite: true,
    });

    if (!result.ok) {
      return NextResponse.json(
        { ok: false, error: result.error },
        { status: result.status }
      );
    }

    return NextResponse.json({
      ok: true,
      record: sanitizePublicHandle(result.record),
      verificationNote:
        !verified && (body.meAddress || body.meId)
          ? 'Handle saved for your wallet. To display the Verified ME ID badge, bind this 0x wallet as your ME Pass sub-account on ME Hub.'
          : null,
    });
  } catch {
    return NextResponse.json(
      { ok: false, error: 'Unable to save TekPay handle right now.' },
      { status: 400 }
    );
  }
}
