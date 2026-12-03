const base = new URL(process.env.FLYD_VIEW_URL || "http://127.0.0.1:4818/");
if (base.protocol !== "http:" || !["127.0.0.1", "localhost", "[::1]"].includes(base.hostname)) {
  throw new Error("FLYD_VIEW_URL must use a loopback HTTP address");
}

const get = async (path) => {
  const response = await fetch(new URL(path, base));
  if (!response.ok) throw new Error(`${path} returned HTTP ${response.status}`);
  return response.json();
};

const { token } = await get("/api/token");
const { sessions } = await get("/api/sessions");
if (!token || !sessions?.[0]?.id) throw new Error("Open a Flyd conversation before running this check");

const response = await fetch(new URL("/api/send", base), {
  method: "POST",
  headers: { "content-type": "application/json", "x-flyd-view-token": token },
  body: JSON.stringify({
    session: sessions[0].id,
    text: "Ask the coding team for a read-only review of the Flyd Bare implementation. Check whether COS verification is represented truthfully in the Bare graph and report one factual observation. Do not edit files or run commands.",
  }),
});
const receipt = await response.json();
if (!response.ok) throw new Error(receipt.error || `The message returned HTTP ${response.status}`);
process.stdout.write(JSON.stringify({ sent: true, session: sessions[0].id, id: receipt.id }) + "\n");
