import assert from "node:assert/strict";
import semver from "semver";

const authParent = "better-auth";
const authPeer = "drizzle-orm";

export function authPeerDependencyRules(dependencies) {
  const parentVersion = dependencies?.[authParent];
  const peerVersion = dependencies?.[authPeer];
  assert.equal(
    semver.valid(parentVersion),
    parentVersion,
    `${authParent} must be one exact selected version`,
  );
  assert.equal(
    semver.valid(peerVersion),
    peerVersion,
    `${authPeer} must be one exact selected version`,
  );
  return {
    [`${authParent}@${parentVersion}>${authPeer}`]: peerVersion,
  };
}
