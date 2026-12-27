import type { Response } from "express";
import type { OAuthServerProvider, AuthorizationParams } from "@modelcontextprotocol/sdk/server/auth/provider.js";
import type { OAuthClientInformationFull, OAuthTokens } from "@modelcontextprotocol/sdk/shared/auth.js";
import type { AuthInfo } from "@modelcontextprotocol/sdk/server/auth/types.js";
import { InvalidClientMetadataError, InvalidGrantError, InvalidRequestError, InvalidTokenError } from "@modelcontextprotocol/sdk/server/auth/errors.js";
import { config } from "./config.js";
import { audit, one, q, tx, type Db } from "./db.js";
import { sha256, token, UserError } from "./util.js";

export const SCOPE = "sites";
const ACCESS_SEC = 3600;
const REFRESH_DAYS = 60;
/** Желі үзіліп, Claude сұрауды қайталаса, ескі refresh токен осы уақыт ішінде жарамды. */
const REFRESH_GRACE_MS = 60_000;

function redirectAllowed(uri: string): boolean {
  if (!URL.canParse(uri)) return false;
  const u = new URL(uri);
  if (!config.redirectHosts.includes(u.hostname)) return false;
  return u.protocol === "https:" || (u.protocol === "http:" && ["localhost", "127.0.0.1"].includes(u.hostname));
}
function checkResource(r?: URL): void {
  if (r && r.href.replace(/\/$/, "") !== config.mcpUrl.href && r.href.replace(/\/$/, "") !== config.origin) {
    throw new InvalidRequestError("Unknown resource");
  }
}

async function issue(clientId: string, userId: string, family: string, db: Db): Promise<OAuthTokens> {
  const access = token();
  const refresh = token();
  await q(
    `insert into oauth_tokens (token_hash, kind, family, client_id, user_id, expires_at) values
     ($1,'access',$3,$4,$5, now() + make_interval(secs => $6)), ($2,'refresh',$3,$4,$5, now() + make_interval(days => $7))`,
    [sha256(access), sha256(refresh), family, clientId, userId, ACCESS_SEC, REFRESH_DAYS], db,
  );
  return { access_token: access, refresh_token: refresh, token_type: "Bearer", expires_in: ACCESS_SEC, scope: SCOPE };
}

export const provider: OAuthServerProvider = {
  clientsStore: {
    async getClient(id) {
      return (await one("select data from oauth_clients where client_id = $1", [id]))?.data as OAuthClientInformationFull | undefined;
    },
    async registerClient(client) {
      const c = client as OAuthClientInformationFull;
      if (!c.redirect_uris.length || !c.redirect_uris.every((u) => redirectAllowed(String(u)))) {
        throw new InvalidClientMetadataError("redirect_uri host is not allowed");
      }
      await q("insert into oauth_clients (client_id, data) values ($1,$2)", [c.client_id, JSON.stringify(c)]);
      return c;
    },
  },

  async authorize(client: OAuthClientInformationFull, params: AuthorizationParams, res: Response) {
    checkResource(params.resource);
    const id = token();
    await q("insert into oauth_requests values ($1,$2,$3, now() + interval '30 minutes')", [
      sha256(id), client.client_id,
      JSON.stringify({ state: params.state, codeChallenge: params.codeChallenge, redirectUri: params.redirectUri }),
    ]);
    res.redirect(302, `/connect/approve?id=${id}`);
  },

  async challengeForAuthorizationCode(client, code) {
    const r = await one("select code_challenge from oauth_codes where code_hash = $1 and client_id = $2 and expires_at > now()", [sha256(code), client.client_id]);
    if (!r) throw new InvalidGrantError("Invalid authorization code");
    return r.code_challenge;
  },

  async exchangeAuthorizationCode(client, code, _verifier, redirectUri, resource) {
    checkResource(resource);
    return tx(async (c) => {
      const r = await one("delete from oauth_codes where code_hash = $1 and client_id = $2 and expires_at > now() returning *", [sha256(code), client.client_id], c);
      if (!r || (redirectUri !== undefined && redirectUri !== r.redirect_uri)) throw new InvalidGrantError("Invalid authorization code");
      await audit(r.user_id, "Claude қосылды", "", c);
      return issue(client.client_id, r.user_id, token(16), c);
    });
  },

  async exchangeRefreshToken(client, refreshToken, _scopes, resource) {
    checkResource(resource);
    const result = await tx(async (c) => {
      const r = await one(
        `select t.*, u.blocked from oauth_tokens t join users u on u.id = t.user_id
         where token_hash = $1 and kind = 'refresh' and client_id = $2 and expires_at > now() for update of t`,
        [sha256(refreshToken), client.client_id], c,
      );
      if (!r || r.blocked) return null;
      if (r.used_at && Date.now() - r.used_at.getTime() > REFRESH_GRACE_MS) {
        // Қолданылған токен қайта келді: ұрланған болуы мүмкін, бүкіл қосылымды жабамыз.
        await q("delete from oauth_tokens where family = $1", [r.family], c);
        return null;
      }
      await q("update oauth_tokens set used_at = coalesce(used_at, now()) where token_hash = $1", [r.token_hash], c);
      return issue(client.client_id, r.user_id, r.family, c);
    });
    if (!result) throw new InvalidGrantError("Invalid refresh token");
    return result;
  },

  async verifyAccessToken(t): Promise<AuthInfo> {
    const r = await one(
      `select t.client_id, t.user_id, t.expires_at from oauth_tokens t join users u on u.id = t.user_id
       where token_hash = $1 and kind = 'access' and expires_at > now() and not u.blocked`,
      [sha256(t)],
    );
    if (!r) throw new InvalidTokenError("Invalid or expired token");
    return { token: t, clientId: r.client_id, scopes: [SCOPE], expiresAt: Math.floor(r.expires_at.getTime() / 1000), resource: config.mcpUrl, extra: { userId: r.user_id } };
  },

  async revokeToken(client, request) {
    await q("delete from oauth_tokens where family in (select family from oauth_tokens where token_hash = $1 and client_id = $2)", [sha256(request.token), client.client_id]);
  },
};

export async function getAuthRequest(id: string) {
  const r = await one(
    "select r.*, c.data->>'client_name' as client_name from oauth_requests r join oauth_clients c using (client_id) where id = $1 and expires_at > now()",
    [sha256(id)],
  );
  if (!r) throw new UserError("Қосылу сұрауының мерзімі өтті. Claude-қа қайтып, Connect батырмасын қайта басыңыз");
  return { clientName: (r.client_name as string | null) || "Claude", redirectUri: r.params.redirectUri as string };
}

/** Пайдаланушы жауабынан кейін браузер баратын адресті қайтарады. */
export async function answerAuthRequest(id: string, userId: string, allow: boolean): Promise<string> {
  return tx(async (c) => {
    const r = await one("delete from oauth_requests where id = $1 and expires_at > now() returning *", [sha256(id)], c);
    if (!r) throw new UserError("Қосылу сұрауының мерзімі өтті. Claude-қа қайтып, Connect батырмасын қайта басыңыз");
    const url = new URL(r.params.redirectUri);
    if (r.params.state) url.searchParams.set("state", r.params.state);
    if (!allow) {
      url.searchParams.set("error", "access_denied");
      return url.href;
    }
    const code = token();
    await q("insert into oauth_codes values ($1,$2,$3,$4,$5, now() + interval '5 minutes')", [sha256(code), r.client_id, userId, r.params.codeChallenge, r.params.redirectUri], c);
    url.searchParams.set("code", code);
    return url.href;
  });
}
