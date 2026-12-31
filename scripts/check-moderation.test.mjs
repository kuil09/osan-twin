// node --experimental-strip-types --test scripts/check-moderation.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { randomBytes } from "node:crypto";

process.env.NODE_ENV="production";
process.env.DATABASE_URL="postgres://example.invalid/runtime";
delete process.env.OSAN_ENABLE_COMMUNITY;
delete process.env.OSAN_REVIEW_TOKEN;
const modePath=new URL("../src/lib/community-mode.ts",import.meta.url).href;
const authPath=new URL("../src/lib/moderation.ts",import.meta.url).href;
registerHooks({ resolve(id,context,next) {
  if(id==="@/lib/community-mode") return next(modePath+"?"+new URL(context.parentURL).searchParams.get("mode"),context);
  return next(id,context);
}});

test("원격 DB를 연결해도 쓰기·검토는 별도 설정이 있어야 한다",async()=>{
  for (const env of ["production","development"]) {
    process.env.NODE_ENV=env;
    const mode=await import(modePath+"?"+env);
    assert.equal(mode.localReview,false);
    assert.equal(mode.communityEnabled,false);
  }
  process.env.NODE_ENV="production";
  process.env.OSAN_ENABLE_COMMUNITY="1";
  process.env.OSAN_REVIEW_TOKEN="bad";
  assert.equal((await import(modePath+"?bad")).communityEnabled,false);
});

test("승인된 서버 토큰만 검토할 수 있고 방문자 쿠키와 쿼리 값은 권한이 없다",async()=>{
  const token=randomBytes(32).toString("base64url");
  process.env.OSAN_ENABLE_COMMUNITY="1";
  process.env.OSAN_REVIEW_TOKEN=token;
  const {canModerate}=await import(authPath+"?mode=admin");
  const req=authorization=>new Request("https://app.invalid/api/posts?review=1&token="+token,
    {headers:{authorization,cookie:"osan_visitor="+token}});
  assert.equal(canModerate(req("")),false);
  assert.equal(canModerate(req("Basic "+token)),false);
  assert.equal(canModerate(req("Bearer "+randomBytes(32).toString("base64url"))),false);
  assert.equal(canModerate(req("Bearer "+token)),true);
  delete process.env.OSAN_REVIEW_TOKEN;
  assert.equal(canModerate(req("Bearer "+token)),false);
});
