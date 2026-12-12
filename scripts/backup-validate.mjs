// Validate a Zaiqa backup export (admin export JSON or export-sqlite JSON)
// and write a manifest. Usage:
//   node scripts/backup-validate.mjs <export.json> [manifest.json]
// Checks structure + counts, confirms no secret fields are present, and
// lists env var NAMES to re-create (values are never read or written).
import fs from 'node:fs';
const [inPath,outPath]=process.argv.slice(2);
if(!inPath){console.error('usage: node scripts/backup-validate.mjs <export.json> [manifest.json]');process.exit(1);}
const data=JSON.parse(fs.readFileSync(inPath,'utf8'));
const SECRET_KEYS=['password_hash','salt','verification_code_hash','login_code_hash','token_hash','csrf_token'];
let secretHits=[];
function scan(obj,path){ if(!obj||typeof obj!=='object')return;
  for(const [k,v] of Object.entries(obj)){ if(SECRET_KEYS.includes(k)&&v)secretHits.push(path+'.'+k);
    scan(v,path+'.'+k); } }
scan(data,'$');
const counts={};
for(const [k,v] of Object.entries(data)) if(Array.isArray(v)) counts[k]=v.length;
const required=['vendors','menu_items','vendor_hours'];
const missing=required.filter(t=>!Array.isArray(data[t]));
const manifest={app:'zaiqa',validated_at:new Date().toISOString(),source:inPath,
  row_counts:counts,missing_tables:missing,secret_fields_found:secretHits,
  env_vars_to_recreate:['ADMIN_EMAIL','ADMIN_PASSWORD (first boot/rotation only, then remove)',
    'BREVO_API_KEY','BREVO_SENDER_EMAIL','BREVO_SENDER_NAME (optional)','THROTTLE_SALT (optional)',
    'NEVER set in production: LOCAL_DEV_CODES'],
  restore:['1. Deploy zaiqa-netlify preview (free), set env vars in Netlify.',
    '2. node scripts/import-export.mjs <export.json> import.sql — run on preview DB branch.',
    '3. Verify vendors/menus/hours; SAMPLE listings stay labelled, ordering off.',
    '4. Owner signs in (env), re-creates managers (setup code by email).',
    '5. Uploads: re-upload proof/gallery files (Blobs) or copy via dashboard; export JSON holds metadata only.'],
  warning:'Backup contains customer names/phones/addresses (order intents). Store privately.'};
if(outPath)fs.writeFileSync(outPath,JSON.stringify(manifest,null,2));
console.log(JSON.stringify(manifest,null,2));
if(missing.length||secretHits.length){console.error('BACKUP PROBLEM: missing='+missing+' secrets='+secretHits);process.exit(2);}
console.log('Backup export structure OK.');
