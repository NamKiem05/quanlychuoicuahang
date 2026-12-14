export type AccessChecks = {
 authenticated:()=>Promise<boolean>;
 session:()=>Promise<'expired'|'active'|'unavailable'|'mfa_required'>;
 platformAdmin:()=>Promise<boolean|null>;
};

export async function monitorAccess(checks:AccessChecks) {
 if(!await checks.authenticated()) return 401;
 const session=await checks.session();
 if(session==='expired'||session==='mfa_required') return 401;
 if(session!=='active') return 503;
 const permitted=await checks.platformAdmin();
 if(permitted===null) return 503;
 return permitted?200:403;
}
