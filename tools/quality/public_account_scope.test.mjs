import { test } from "node:test";
import assert from "node:assert/strict";
import { pathToFileURL } from "node:url";
import { resolve } from "node:path";

const path = file => pathToFileURL(resolve("apps/api/src/platform/identity", file)).href;
const {createPlatformAuthService} = await import(path("service/platform_auth_service.ts"));
const {MemoryPlatformAuthRepository} = await import(path("repositories/platform_auth_memory_repository.test_support.ts"));
const {PostgresPlatformAuthRepository} = await import(path("repositories/platform_auth_postgres_repository.ts"));
const {platformAuthAuthorizationModel, PLATFORM_PERMISSION_AUTH_USERS_MANAGE, PLATFORM_PERMISSION_AUTH_SERVICE_ACCOUNTS_MANAGE} = await import(path("model/platform_auth_model.ts"));

const home = { organizationId: "fixture", spaceId:"a" };
const other = { ...home, spaceId:"b" };
const actor = { organizationId:home.organizationId, defaultSpaceId:home.spaceId, roles:[], groups:[], status:"active", userId:"admin-test", permissions:[PLATFORM_PERMISSION_AUTH_USERS_MANAGE,PLATFORM_PERMISSION_AUTH_SERVICE_ACCOUNTS_MANAGE] };
async function fixture() {
  const repository = new MemoryPlatformAuthRepository();
  await repository.upsertAuthorizationModel(platformAuthAuthorizationModel());
  const auth = createPlatformAuthService("unused", {}, undefined, {
    repository, objectSecurityReferenceUsage:async()=>({total:0,usages:[]})
  });
  const {serviceAccount} = await auth.createServiceAccount({name:"intake-test"},actor);
  const user = await repository.getUser(serviceAccount.userId,home);
  assert.ok(user);
  return {repository,auth,serviceAccount,user};
}
test("public service user cannot be managed as a regular user even from another space",async()=>{
  const {repository,auth,user,serviceAccount} = await fixture();
  const version = { expectedUpdatedAt:user.updatedAt };
  for (const scope of [other,home]) {
    const manager = {...actor,defaultSpaceId:scope.spaceId};
    await assert.rejects(auth.deleteUser(user.userId,version,manager),e=>e.status===409 && e.message.includes("service-account"));
    await assert.rejects(auth.updateUser(user.userId,{...version,status:"disabled"},manager),e=>e.status===409 && e.message.includes("service-account"));
    assert.equal(await auth.resolveHumanObjectSecurityPrincipal(user.userId,scope),null);
    assert.equal((await repository.getUser(user.userId,home)).status,"active");
  }
  assert.ok(await repository.getServiceAccount(serviceAccount.serviceAccountId,home));
  await auth.deleteServiceAccount(serviceAccount.serviceAccountId,{expectedUpdatedAt:serviceAccount.updatedAt},actor);
  assert.equal(await repository.getUser(user.userId,home),null);
});
test("public service identity is excluded before native human checkpoint",async()=>{
  const repository = {readObjectSecurityPrincipalInputs(){throw Error("unexpected query")},getServiceAccountByUserId(){throw Error("unexpected query")}};
  const auth=createPlatformAuthService("unused",{},undefined,{repository});
  assert.equal(await auth.resolveHumanExecutionActor("svcuser_fixture",other),null);
});
test("public postgres deletion SQL checks service ownership and binds the target account and user",async()=>{
  const {user,serviceAccount} = await fixture();
  const calls=[];
  const query=async(sql,params)=>{
    calls.push({sql,params});
    return {rowCount:1,rows:[{count:0}]};
  };
  const repository=Object.create(PostgresPlatformAuthRepository.prototype);
  repository.pool={query,connect:async()=>({query,release(){}})};
  await repository.commitUserDeletion(user,{eventType:"auth.user_deleted"},user.updatedAt);
  const deletion=calls.find(c=>c.sql.includes("delete from platform_auth_users"));
  assert.match(deletion.sql,/default_space_id = \$3[\s\S]*not exists[\s\S]*from platform_auth_service_accounts/);
  assert.deepEqual(deletion.params,[user.userId,home.organizationId,home.spaceId,user.updatedAt]);
  await repository.commitServiceAccountDeletion(serviceAccount,user,{eventType:"auth.service_account_deleted"},serviceAccount.updatedAt,user.updatedAt);
  const lock=calls.find(c=>c.sql.includes("select 1 from platform_auth_service_accounts"));
  assert.deepEqual(lock.params,[serviceAccount.serviceAccountId,home.organizationId,home.spaceId,user.userId,serviceAccount.updatedAt]);
});
