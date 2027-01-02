// The verifier is the only value to install in production. The plaintext
// never leaves this directory except for a direct, authenticated report read.
import { randomBytes, createHash } from "node:crypto";
import { homedir } from "node:os";
import { constants, mkdirSync, lstatSync, openSync, closeSync, writeFileSync, readFileSync } from "node:fs";
import { join } from "node:path";

process.umask(0o077);
const dir = join(homedir(),"Library/Application Support/osan-twin/analytics");
mkdirSync(dir,{mode:0o700,recursive:true});
function requireOwner(path,mode) {
  const stat=lstatSync(path);
  if ((mode===0o700 ? !stat.isDirectory() : !stat.isFile()) ||
      stat.uid!==process.getuid() || (stat.mode&0o777)!==mode) throw Error("Check report key permissions");
}
requireOwner(dir,0o700);
const file=join(dir,"read.key");
if (process.argv[2]==="--create") {
  const fd=openSync(file,"wx",0o600);
  try { writeFileSync(fd,randomBytes(32).toString("hex")); } finally { closeSync(fd); }
} else if(process.argv[2]!=="--verifier") throw Error("Use --create once or --verifier on this Mac");
requireOwner(file,0o600);
const fd=openSync(file,constants.O_RDONLY|constants.O_NOFOLLOW);
try {
  const key=readFileSync(fd,"utf8");
  if (!/^[a-f0-9]{64}$/.test(key)) throw Error("Check report key format");
  process.stdout.write(createHash("sha256").update(key).digest("hex")+"\n");
} finally { closeSync(fd); }
