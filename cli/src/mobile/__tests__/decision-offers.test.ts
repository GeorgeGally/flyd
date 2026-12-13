import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { openObjective, mutateObjective, readObjective } from "../../command/cos/objectives.js";
import { IntelligenceEventStore } from "../../intelligence/event-store.js";
import { mobileDecisionAction, mobileDecisionCards, mobileDecisionReceipt } from "../decision-offers.js";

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
