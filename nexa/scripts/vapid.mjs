// Makes a VAPID key pair for Web Push. Run it yourself and paste the values into the host's environment
// (Vercel: Settings > Environment Variables). Keep the private key out of chat, git and logs.
import { generateVAPIDKeys } from "web-push";

const keys = generateVAPIDKeys();
console.log("Add these three variables (Production and Preview). The private key is a secret.\n");
console.log(`VAPID_PUBLIC_KEY=${keys.publicKey}`);
console.log(`VAPID_PRIVATE_KEY=${keys.privateKey}`);
console.log("VAPID_SUBJECT=mailto:<an address of the company>");
