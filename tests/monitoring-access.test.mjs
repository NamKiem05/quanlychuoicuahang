import test from 'node:test';
import assert from 'node:assert/strict';
import {monitorAccess} from '../src/lib/monitoring/access.ts';

for(const [label,authenticated,session,permission,expected] of [
 ['super admin',true,'active',true,200],['platform staff without permission',true,'active',false,403],
 ['store owner',true,'active',false,403],['store staff',true,'active',false,403],
 ['expired admin',true,'expired',true,401],['anonymous',false,'active',true,401],
 ['role lookup failed',true,'active',null,503],['session lookup failed',true,'unavailable',true,503]
]){
 test(label,async()=>assert.equal(await monitorAccess({
 authenticated:async()=>authenticated,session:async()=>session,platformAdmin:async()=>permission
 }),expected));
}
