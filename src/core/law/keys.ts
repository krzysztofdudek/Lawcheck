export const TOP_KEYS = ['lawcheck', 'required', 'ignored', 'data', 'rules', 'types', 'signers'];
export const RULE_KEYS = ['why', 'status', 'scope', 'context', 'companion', 'reviewer'];
export const TYPE_KEYS = ['about', 'paths', 'content', 'rules', 'types', 'may_use', 'waivers', 'language'];

export const ID = /^[a-z0-9]+(-[a-z0-9]+)*$/;
// 32 bytes in base64url without padding: the last of the 43 characters carries 4 bits and two zero bits, so one spelling per key.
export const KEY_TEXT = /^[A-Za-z0-9_-]{42}[AEIMQUYcgkosw048]$/;
