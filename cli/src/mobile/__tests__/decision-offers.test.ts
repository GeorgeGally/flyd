import { request as httpRequest } from "node:http";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { openObjective, mutateObjective, readObjective } from "../../command/cos/objectives.js";
import { IntelligenceEventStore } from "../../intelligence/event-store.js";
import { mobileDecisionAction, mobileDecisionCards, mobileDecisionReceipt } from "../decision-offers.js";
import { MobileAuth, COOKIE } from "../auth.js";
import { MobileRequests } from "../requests.js";
import { MobileServer } from "../server.js";

let dir: string;
const previous = {
  flyd:process.env.FLYD_DIR,command:process.env.FLYD_COMMAND_DIR,
  bridge:process.env.FLYD_COS_BRIDGE,loop:process.env.FLYD_DECISION_LOOP,
  mobile:process.env.FLYD_MOBILE_DECISIONS,
};
beforeEach(()=>{
  dir=mkdtempSync(join(tmpdir(),"flyd-mobile-decision-"));
  process.env.FLYD_DIR=dir;
  process.env.FLYD_COMMAND_DIR=join(dir,"command");
  process.env.FLYD_COS_BRIDGE="1";
  process.env.FLYD_DECISION_LOOP="1";
  process.env.FLYD_MOBILE_DECISIONS="1";
  new IntelligenceEventStore().close();
});
afterEach(()=>{
  const values:Record<string,string|undefined>={
    FLYD_DIR:previous.flyd,FLYD_COMMAND_DIR:previous.command,
    FLYD_COS_BRIDGE:previous.bridge,FLYD_DECISION_LOOP:previous.loop,
    FLYD_MOBILE_DECISIONS:previous.mobile,
  };
  for(const [key,val] of Object.entries(values)){
    if(val===undefined)delete process.env[key];else process.env[key]=val;
  }
  rmSync(dir,{recursive:true,force:true});
});
function setup(sessionId="mobile",project?:string) {
  const objective=openObjective({words:"Review a bounded shortfall",flydNotes:"",
    origin:{surface:"chat",sessionId},...(project?{project:{name:project}}:{})});
  const reportId=objective.id+":decision";
  mutateObjective(objective.id,current=>current&&({
    ...current,status:"needs_george",briefRevision:0,
    brief:{team:"coding",outcome:"bounded",doneWhen:["reviewed"],
      decisions:{comesBack:[],settledByPolicy:[]}},
    plan:[{key:"r1",team:"coding",outcome:"bounded",doneWhen:["reviewed"],
      attempt:1,validFor:0,state:"failed",failure:"short"}],
    reportIds:[reportId],
    waitingOn:{reportId,kind:"accept",question:"Take it as it is?",
      briefRevision:0,at:new Date().toISOString()},
  }));
  return {objectiveId:objective.id,reportId};
}
describe("same-owner mobile CoS choices",()=>{
  it("projects only mobile-origin current waits and no Mac-only or private-project cards",()=>{
    setup("window:12345678");
    setup("mobile","Other project");
    expect(mobileDecisionCards()).toEqual([]);
    const {objectiveId}=setup("mobile");
    const cards=mobileDecisionCards();
    expect(cards).toHaveLength(1);
    expect(cards[0]).toMatchObject({kind:"decision",status:"ready",text:"Take it as it is?"});
    expect(cards[0]?.id).toContain(objectiveId);
    expect(cards[0]?.actions.map(a=>a.label)).toEqual(["Take it as it is"]);
  });
  it("revalidates exact server action and acknowledges lost HTTP responses without redelivery",async()=>{
    const {objectiveId}=setup();
    const card=mobileDecisionCards()[0]!;
    const request={offerKey:card.id,actionId:card.actions[0]!.id,
      expectedRevision:card.revision,submissionId:"mobile-once-12345"};
    expect(await mobileDecisionAction({...request,actionId:"f".repeat(24)})).toBe("stale");
    expect(await mobileDecisionAction({...request,expectedRevision:card.revision-1})).toBe("stale");
    expect(mobileDecisionReceipt(request)).toBe("missing");
    expect(await mobileDecisionAction(request)).toBe("delivered");
    expect(mobileDecisionReceipt(request)).toBe("delivered");
    expect(mobileDecisionCards()).toEqual([]);
    const saved=readObjective(objectiveId)!;
    expect(saved.decisionReceipts).toHaveLength(1);
    expect(await mobileDecisionAction(request)).toBe("delivered");
    expect(readObjective(objectiveId)?.decisionReceipts).toHaveLength(1);
  });
  it("runs one real HTTP decision cycle through the canonical CoS source without a second ticket", async () => {
    const { objectiveId } = setup();
    const db = new IntelligenceEventStore();
    const auth = new MobileAuth(join(dir, "paired"));
    const login = auth.login(auth.pair())!;
    const origin = "https://mobile.example.test";
    const app = new MobileServer({
      origin, auth, requests: new MobileRequests(db), answer: async () => "",
      decisionCards: mobileDecisionCards, decide: mobileDecisionAction,
      decisionReceipt: mobileDecisionReceipt,
    });
    const port = await app.listen(0);
    const send = (path: string, data?: object): Promise<{ code: number; payload: Record<string, any> }> =>
      new Promise((resolve, reject) => {
        const req = httpRequest(`http://127.0.0.1:${port}${path}`, {
          method: data ? "POST" : "GET",
          headers: {
            Host: "mobile.example.test", Origin: origin,
            Cookie: `${COOKIE}=${login.token}`,
            "x-flyd-view-token": login.session.csrf,
            ...(data ? { "Content-Type": "application/json" } : {}),
          },
        }, res => {
          let body = ""; res.on("data", chunk => { body += chunk; });
          res.on("end", () => resolve({ code: res.statusCode ?? 0, payload: JSON.parse(body) }));
        });
        req.on("error", reject); req.end(data ? JSON.stringify(data) : undefined);
      });
    try {
      const snapshot = await send("/api/state");
      expect(snapshot.code).toBe(200);
      expect(snapshot.payload.requests).toHaveLength(1);
      const card = snapshot.payload.requests[0];
      expect(card.id).toContain(objectiveId);
      const intent = { offerKey: card.id, actionId: card.actions[0].id,
        expectedRevision: card.revision, submissionId: "same-intent-12345678" };
      expect((await send("/api/decision-status", intent)).payload.status).toBe("missing");
      expect((await send("/api/decision", intent)).payload.status).toBe("delivered");
      expect((await send("/api/decision-status", intent)).payload.status).toBe("delivered");
      expect((await send("/api/state")).payload.requests).toEqual([]);
      expect((await send("/api/decision", intent)).payload.status).toBe("delivered");
      expect(readObjective(objectiveId)?.decisionReceipts).toHaveLength(1);
      expect((await send("/api/decision-status", { ...intent, actionId: "e".repeat(24) })).payload.status).toBe("stale");
      const store = new IntelligenceEventStore();
      try { store.eraseSource("chat.cognition"); } finally { store.close(); }
      expect((await send("/api/decision-status", intent)).payload.status).toBe("stale");
      expect((await send("/api/state")).payload.requests).toEqual([]);
    } finally {
      await app.close();
      db.close();
    }
  });

  it("fails closed across source erasure and missing one-tap capability",async()=>{
    setup();
    const card=mobileDecisionCards()[0]!;
    const request={offerKey:card.id,actionId:card.actions[0]!.id,
      expectedRevision:card.revision,submissionId:"mobile-erased-123"};
    const store=new IntelligenceEventStore();
    try{store.eraseSource("chat.cognition");}finally{store.close();}
    expect(mobileDecisionCards()).toEqual([]);
    expect(await mobileDecisionAction(request)).toBe("stale");
    expect(mobileDecisionReceipt(request)).toBe("stale");
    process.env.FLYD_MOBILE_DECISIONS="0";
    expect(await mobileDecisionAction(request)).toBe("stale");
  });
});
