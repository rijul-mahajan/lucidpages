import { WORKER_URL } from "./engine";
import { updatePass } from "./settings";

/**
 * Asks Google who this is, once, for a daily limit of one's own on the free models. Only a signed
 * pass is kept, never the account. Throws if it doesn't work out, including when it's called off.
 */
export async function signIn(): Promise<void> {
  const session = `${WORKER_URL}/session`;
  const read = async <T>(response: Response): Promise<T> => {
    if (!response.ok) throw new Error(`${response.status} ${await response.text()}`);
    return (await response.json()) as T;
  };
  const { clientId } = await read<{ clientId: string }>(await fetch(session));
  const nonce = crypto.randomUUID();
  const query = new URLSearchParams({
    client_id: clientId,
    response_type: "id_token",
    // Just an account number. No name, email or picture.
    scope: "openid",
    redirect_uri: chrome.identity.getRedirectURL(),
    nonce,
    prompt: "select_account",
  });
  const back = await chrome.identity.launchWebAuthFlow({
    url: `https://accounts.google.com/o/oauth2/v2/auth?${query}`,
    interactive: true,
  });
  const idToken = new URLSearchParams(new URL(back ?? "").hash.slice(1)).get("id_token");
  const body = JSON.stringify({ idToken, nonce });
  const { pass } = await read<{ pass: string }>(await fetch(session, { method: "POST", body }));
  await updatePass(pass);
}
