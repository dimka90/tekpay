import { NextRequest, NextResponse } from 'next/server';
import { getLiveFxRates } from '@/lib/fx-server';
import { findHandleRecord } from '@/lib/handles';
import { verifyMeIdOnHub } from '@/lib/me-hub-verify';
import {
  extractRecipientTokenFromPrompt,
  parseAndScreenPaymentPrompt,
  type ResolvedRecipientHint,
} from '@/lib/scam-guard';

export const dynamic = 'force-dynamic';

interface LocalContactInput {
  alias: string;
  displayName?: string;
  wallet: string;
  meAddress?: string | null;
  meId?: string | null;
}

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as {
      prompt?: string;
      agentMaxPerTx?: number;
      agentDailyCap?: number;
      localContacts?: LocalContactInput[];
    };

    const prompt = (body.prompt || '').trim();
    if (!prompt) {
      return NextResponse.json(
        { ok: false, error: 'Please describe the payment you want TekPay to review.' },
        { status: 400 }
      );
    }

    // Resolve @handle (global verified handles OR caller's own private local contacts),
    // me1..., ME ID, or 0x... live before running 5-layer scam screening.
    const extracted = extractRecipientTokenFromPrompt(prompt);
    let resolvedRecipient: ResolvedRecipientHint | null = null;

    if (extracted) {
      const handleRec = findHandleRecord(extracted);
      if (handleRec) {
        resolvedRecipient = {
          displayName: handleRec.displayName,
          handle: handleRec.handle,
          wallet: handleRec.wallet,
          meAddress: handleRec.meAddress,
          meId: handleRec.meId,
          verified: handleRec.verified,
          verifiedNetwork: handleRec.verifiedNetwork,
        };
      } else if (extracted.startsWith('@') && Array.isArray(body.localContacts)) {
        const cleanTag = extracted.slice(1).toLowerCase();
        const contact = body.localContacts.find(
          (c) =>
            typeof c?.alias === 'string' &&
            c.alias.toLowerCase() === cleanTag &&
            typeof c?.wallet === 'string' &&
            /^0x[a-fA-F0-9]{40}$/.test(c.wallet)
        );
        if (contact) {
          // Verify the saved contact's wallet live against ME Hub; never trust client verified flag
          const hub = await verifyMeIdOnHub(contact.wallet, 'auto');
          resolvedRecipient = {
            displayName: contact.displayName || `@${cleanTag} (Saved Contact)`,
            handle: cleanTag,
            wallet: contact.wallet,
            meAddress: hub.info?.address || contact.meAddress || null,
            meId: hub.info?.did || null,
            verified: hub.verified,
            verifiedNetwork: hub.network,
          };
        }
      } else if (!extracted.startsWith('@')) {
        const hub = await verifyMeIdOnHub(extracted, 'auto');
        if (hub.verified && hub.info) {
          resolvedRecipient = {
            displayName: 'Verified ME ID Holder',
            handle: null,
            wallet:
              hub.info.subAccount && /^0x[a-fA-F0-9]{40}$/.test(hub.info.subAccount)
                ? hub.info.subAccount
                : /^0x[a-fA-F0-9]{40}$/.test(extracted)
                  ? extracted
                  : null,
            meAddress:
              hub.info.address || (extracted.startsWith('me1') ? extracted : null),
            meId: hub.info.did,
            verified: true,
            verifiedNetwork: hub.network,
          };
        }
      }
    }

    const fx = await getLiveFxRates();
    const proposal = parseAndScreenPaymentPrompt(prompt, {
      agentMaxPerTx: body.agentMaxPerTx,
      agentDailyCap: body.agentDailyCap,
      ngnPerUsd: fx.rates.NGN,
      resolvedRecipient,
    });

    return NextResponse.json({
      ok: true,
      proposal,
      fxRateNgnPerUsd: fx.rates.NGN,
    });
  } catch {
    return NextResponse.json(
      { ok: false, error: 'Failed to parse payment intent.' },
      { status: 400 }
    );
  }
}
