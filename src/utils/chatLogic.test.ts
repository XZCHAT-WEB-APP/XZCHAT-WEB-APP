import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  isValidUserId,
  validateContactSearchId,
  sanitizeModelId,
  getRoleDailyLimit,
  isUnlimitedQuota,
  formatQuotaDisplay,
  parseGroupBotCommand,
  buildBotMenuText,
  canSendInGroup,
  getMaxCharsForRole,
  inferMime,
  isVideoFile,
  isImageFile,
  isSafeHttpUrl,
  transitionStickerPlayback,
  evaluateAntiCoup,
  isGroupId,
  DEFAULT_AI_MODEL,
  MAX_FILE_BYTES,
  MAX_SERVER_MEDIA_RELAY_BYTES,
  OFFICIAL_GROUP_ID,
  SYSTEM_BOT_ID,
  TEAM_META,
  AVATAR_FRAMES,
  canUseAvatarFrame,
  resolveEffectiveAvatarFrame,
  isHiddenTeamId,
  CHAT_COLOR_THEMES,
  STORY_FILTERS,
  STORY_MUSIC_TRACKS,
} from './chatLogic.ts';

describe('XZChat ID & contact search rules', () => {
  it('accepts official team IDs 1-3, 6-digit, and 8-digit numeric member IDs', () => {
    assert.equal(isValidUserId('1'), true);
    assert.equal(isValidUserId('2'), true);
    assert.equal(isValidUserId('3'), true);
    assert.equal(isValidUserId('482913'), true);
    assert.equal(isValidUserId(' 100001 '), true);
    assert.equal(isValidUserId('12345678'), true);
  });

  it('rejects invalid IDs, letters, wildcards, and wrong digit counts', () => {
    assert.equal(isValidUserId(''), false);
    assert.equal(isValidUserId('4'), false);
    assert.equal(isValidUserId('12345'), false);
    assert.equal(isValidUserId('1234567'), false);
    assert.equal(isValidUserId('123456789'), false);
    assert.equal(isValidUserId('abc123'), false);
    assert.equal(isValidUserId('*'), false);
  });

  it('validates contact search targets ONLY another valid numeric ID', () => {
    assert.deepEqual(validateContactSearchId('1', '482913'), { ok: true, targetId: '1' });
    assert.deepEqual(validateContactSearchId(' 654 321 ', '482913'), { ok: true, targetId: '654321' });

    const selfErr = validateContactSearchId('482913', '482913');
    assert.equal(selfErr.ok, false);

    const emptyErr = validateContactSearchId('   ', '482913');
    assert.equal(emptyErr.ok, false);

    const alphaErr = validateContactSearchId('XZURE', '482913');
    assert.equal(alphaErr.ok, false);

    const wildcardErr = validateContactSearchId('%', '482913');
    assert.equal(wildcardErr.ok, false);

    const badLenErr = validateContactSearchId('999', '482913');
    assert.equal(badLenErr.ok, false);
  });
});

describe('XZChat roles, quotas, file cap, and model sanitization', () => {
  it('enforces role-based daily AI limits (OWNER unlimited, Team 300, Member 150), 50MB cap, and char caps', () => {
    assert.equal(getRoleDailyLimit('OWNER'), -1);
    assert.equal(getRoleDailyLimit('TANGAN_KANAN'), 300);
    assert.equal(getRoleDailyLimit('TANGAN_KIRI'), 300);
    assert.equal(getRoleDailyLimit('MEMBER'), 150);

    assert.equal(isUnlimitedQuota('OWNER', -1), true);
    assert.equal(isUnlimitedQuota('OWNER', 150), true);
    assert.equal(isUnlimitedQuota('TANGAN_KANAN', 300), false);
    assert.equal(isUnlimitedQuota('MEMBER', 150), false);

    assert.equal(formatQuotaDisplay(-1, -1, 'OWNER'), '∞');
    assert.equal(formatQuotaDisplay(250, 300, 'TANGAN_KANAN'), '250/300');
    assert.equal(formatQuotaDisplay(-5, 150, 'MEMBER'), '0/150');

    assert.equal(MAX_FILE_BYTES, 300 * 1024 * 1024);
    assert.equal(MAX_SERVER_MEDIA_RELAY_BYTES, 300 * 1024 * 1024);

    assert.equal(getMaxCharsForRole('OWNER'), 1500);
    assert.equal(getMaxCharsForRole('TANGAN_KANAN'), 1500);
    assert.equal(getMaxCharsForRole('TANGAN_KIRI'), 1500);
    assert.equal(getMaxCharsForRole('MEMBER'), 600);
  });

  it('sanitizes AI model identifiers to standard Gemini API key options (no Helium)', () => {
    assert.equal(sanitizeModelId('gemini-helium'), DEFAULT_AI_MODEL);
    assert.equal(sanitizeModelId('gemini-3.5-flash-lite'), 'gemini-3.5-flash-lite');
    assert.equal(sanitizeModelId('gemini-2.5-flash'), 'gemini-2.5-flash');
    assert.equal(sanitizeModelId('gemini-2.5-flash-lite'), 'gemini-2.5-flash-lite');
    assert.equal(sanitizeModelId('gemini-4-hydrogen'), 'gemini-4-hydrogen');
    assert.equal(sanitizeModelId('unknown-model'), DEFAULT_AI_MODEL);
    assert.equal(sanitizeModelId(undefined), DEFAULT_AI_MODEL);
  });
});

describe('XZChat media, MIME, and URL safety helpers', () => {
  it('infers MIME types accurately from extensions and fallbacks', () => {
    assert.equal(inferMime('', 'clip.mp4', 'video'), 'video/mp4');
    assert.equal(inferMime('application/octet-stream', 'voice.webm', 'audio'), 'audio/webm');
    assert.equal(inferMime('', 'sticker.png', 'image'), 'image/png');
    assert.equal(inferMime('video/quicktime', 'video.mov', 'video'), 'video/quicktime');
    assert.equal(inferMime('', 'doc.bin', 'file'), 'application/octet-stream');
  });

  it('classifies video and image files safely', () => {
    assert.equal(isVideoFile({ name: 'demo.mov' }), true);
    assert.equal(isVideoFile({ type: 'video/webm' }), true);
    assert.equal(isVideoFile({ name: 'photo.png', type: 'image/png' }), false);

    assert.equal(isImageFile({ name: 'pic.webp' }), true);
    assert.equal(isImageFile({ type: 'image/jpeg' }), true);
    assert.equal(isImageFile({ name: 'song.mp3', type: 'audio/mpeg' }), false);
  });

  it('allows only http and https URLs', () => {
    assert.equal(isSafeHttpUrl('https://whatsapp.com/channel/0029Vb9G6D71yT2AUCr8ey2c'), true);
    assert.equal(isSafeHttpUrl('http://localhost:3000'), true);
    assert.equal(isSafeHttpUrl('javascript:alert(1)'), false);
    assert.equal(isSafeHttpUrl('data:text/html,<script>alert(1)</script>'), false);
    assert.equal(isSafeHttpUrl('not a url'), false);
  });
});

describe('XZChat sticker single-shot + unlimited replay state machine', () => {
  it('stops cleanly on ENDED without looping and rewinds on PLAY/REPLAY indefinitely', () => {
    const firstPlay = transitionStickerPlayback('idle', 'PLAY');
    assert.deepEqual(firstPlay, { state: 'playing', rewind: true, shouldLoop: false });

    const finished = transitionStickerPlayback(firstPlay.state, 'ENDED');
    assert.deepEqual(finished, { state: 'ended', rewind: false, shouldLoop: false });

    const replayViaPlay = transitionStickerPlayback(finished.state, 'PLAY');
    assert.deepEqual(replayViaPlay, { state: 'playing', rewind: true, shouldLoop: false });

    const finishedAgain = transitionStickerPlayback(replayViaPlay.state, 'ENDED');
    assert.deepEqual(finishedAgain, { state: 'ended', rewind: false, shouldLoop: false });

    const replayExplicit = transitionStickerPlayback(finishedAgain.state, 'REPLAY');
    assert.deepEqual(replayExplicit, { state: 'playing', rewind: true, shouldLoop: false });

    const stopped = transitionStickerPlayback(replayExplicit.state, 'STOP');
    assert.deepEqual(stopped, { state: 'idle', rewind: true, shouldLoop: false });
  });
});

describe('XZChat groups & server Anti-Kudeta state machine', () => {
  it('identifies group thread IDs correctly', () => {
    assert.equal(isGroupId('grp_abc123'), true);
    assert.equal(isGroupId('123456'), false);
    assert.equal(isGroupId('XZURE_AI'), false);
  });

  it('blocks non-Owner admin demoting/kicking another admin and demotes attacker', () => {
    const res = evaluateAntiCoup({
      action: 'demote',
      actorId: '200001',
      actorGlobalRole: 'MEMBER',
      targetId: '300001',
      ownerId: '100001',
      admins: ['100001', '200001', '300001'],
      members: ['100001', '200001', '300001', '400001'],
      botEnabled: true,
      antiKudeta: true,
    });
    assert.equal(res.outcome, 'coup_blocked');
    assert.deepEqual(res.nextAdmins, ['100001', '300001']);
    assert.equal(res.nextMembers.includes('300001'), true);
    assert.equal(res.nextMembers.includes('200001'), true);
  });

  it('blocks non-Owner admin trying to kick Owner when bot is ON', () => {
    const res = evaluateAntiCoup({
      action: 'kick',
      actorId: '200001',
      actorGlobalRole: 'MEMBER',
      targetId: '100001',
      ownerId: '100001',
      admins: ['100001', '200001'],
      members: ['100001', '200001'],
      botEnabled: true,
      antiKudeta: true,
    });
    assert.equal(res.outcome, 'coup_blocked');
    assert.deepEqual(res.nextAdmins, ['100001']);
  });

  it('allows Owner to demote or kick any admin cleanly', () => {
    const res = evaluateAntiCoup({
      action: 'kick',
      actorId: '100001',
      actorGlobalRole: 'OWNER',
      targetId: '200001',
      ownerId: '100001',
      admins: ['100001', '200001'],
      members: ['100001', '200001', '300001'],
      botEnabled: true,
      antiKudeta: true,
    });
    assert.equal(res.outcome, 'allowed');
    assert.deepEqual(res.nextAdmins, ['100001']);
    assert.deepEqual(res.nextMembers, ['100001', '300001']);
  });

  it('returns forbidden when non-Owner targets Owner with bot OFF', () => {
    const res = evaluateAntiCoup({
      action: 'demote',
      actorId: '200001',
      actorGlobalRole: 'MEMBER',
      targetId: '100001',
      ownerId: '100001',
      admins: ['100001', '200001'],
      members: ['100001', '200001'],
      botEnabled: false,
      antiKudeta: true,
    });
    assert.equal(res.outcome, 'forbidden');
    assert.deepEqual(res.nextAdmins, ['100001', '200001']);
  });
});

describe('XZChat group bot command parser & menu builder', () => {
  it('parses .MENU, .HELP, .BRAT, .DARKTP, ALL, and stacked IDs for .HO/.AD/.ADM/.RADM/.OOA/.UOOA', () => {
    assert.deepEqual(parseGroupBotCommand('.MENU'), { cmd: 'menu' });
    assert.deepEqual(parseGroupBotCommand('  .menu '), { cmd: 'menu' });
    assert.deepEqual(parseGroupBotCommand('.help'), { cmd: 'menu' });

    assert.deepEqual(parseGroupBotCommand('.BRAT HELLO'), { cmd: 'brat', text: 'HELLO' });
    assert.deepEqual(parseGroupBotCommand('.brat halo dunia'), { cmd: 'brat', text: 'halo dunia' });

    assert.deepEqual(parseGroupBotCommand('.DARKTP HALO SEMUA'), { cmd: 'darktp', text: 'HALO SEMUA' });
    assert.deepEqual(parseGroupBotCommand('.darktp pengumuman penting'), { cmd: 'darktp', text: 'pengumuman penting' });

    assert.deepEqual(parseGroupBotCommand('.HO ID 3'), { cmd: 'ho', target: ['3'] });
    assert.deepEqual(parseGroupBotCommand('.ho ID 3 ID 2'), { cmd: 'ho', target: ['3', '2'] });
    assert.deepEqual(parseGroupBotCommand('.HO ALL'), { cmd: 'ho', target: 'all' });

    assert.deepEqual(parseGroupBotCommand('.AD ID 3'), { cmd: 'ad', target: ['3'] });
    assert.deepEqual(parseGroupBotCommand('.ad 123456, 654321 123456'), { cmd: 'ad', target: ['123456', '654321'] });
    assert.deepEqual(parseGroupBotCommand('.AD ALL'), { cmd: 'ad', target: 'all' });

    assert.deepEqual(parseGroupBotCommand('.ADM ID 3'), { cmd: 'adm', target: ['3'] });
    assert.deepEqual(parseGroupBotCommand('.adm ID 3 ID 2'), { cmd: 'adm', target: ['3', '2'] });
    assert.deepEqual(parseGroupBotCommand('.ADM ALL'), { cmd: 'adm', target: 'all' });

    assert.deepEqual(parseGroupBotCommand('.RADM ID 3'), { cmd: 'radm', target: ['3'] });
    assert.deepEqual(parseGroupBotCommand('.radm 2 3'), { cmd: 'radm', target: ['2', '3'] });
    assert.deepEqual(parseGroupBotCommand('.RADM ALL'), { cmd: 'radm', target: 'all' });

    assert.deepEqual(parseGroupBotCommand('.RGB GB'), { cmd: 'rgb' });
    assert.deepEqual(parseGroupBotCommand('.rgb'), { cmd: 'rgb' });
    assert.deepEqual(parseGroupBotCommand('.RAC'), { cmd: 'rac' });
    assert.deepEqual(parseGroupBotCommand('.rac all'), { cmd: 'rac' });

    assert.deepEqual(parseGroupBotCommand('.OOA ALL'), { cmd: 'ooa', target: 'all' });
    assert.deepEqual(parseGroupBotCommand('.ooa id 3'), { cmd: 'ooa', target: ['3'] });
    assert.deepEqual(parseGroupBotCommand('.ooa id 3 id 2'), { cmd: 'ooa', target: ['3', '2'] });

    assert.deepEqual(parseGroupBotCommand('.UOOA ALL'), { cmd: 'uooa', target: 'all' });
    assert.deepEqual(parseGroupBotCommand('.uooa id 3 id 2'), { cmd: 'uooa', target: ['3', '2'] });
  });

  it('evaluates group chat lock (.OOA / .UOOA) accurately', () => {
    const lockedGrp = {
      ownerId: '1',
      admins: ['1', '2'],
      onlyAdminChat: true,
      mutedIds: ['482913'],
      allowedIds: ['3'],
    };
    assert.deepEqual(canSendInGroup({ userId: '1', userRole: 'OWNER', group: lockedGrp }), { allowed: true });
    assert.deepEqual(canSendInGroup({ userId: '2', userRole: 'TANGAN_KANAN', group: lockedGrp }), { allowed: true });
    assert.deepEqual(canSendInGroup({ userId: '3', userRole: 'TANGAN_KIRI', group: lockedGrp }), { allowed: true });
    assert.deepEqual(canSendInGroup({ userId: '482913', userRole: 'MEMBER', group: lockedGrp }), {
      allowed: false,
      reason: 'muted',
    });
    assert.deepEqual(canSendInGroup({ userId: '654321', userRole: 'MEMBER', group: lockedGrp }), {
      allowed: false,
      reason: 'only_admin',
    });

    const singleMuted = {
      ownerId: '1',
      admins: ['1'],
      onlyAdminChat: false,
      mutedIds: ['3'],
      allowedIds: [],
    };
    assert.deepEqual(canSendInGroup({ userId: '3', userRole: 'TANGAN_KIRI', group: singleMuted }), {
      allowed: false,
      reason: 'muted',
    });
    assert.deepEqual(canSendInGroup({ userId: '654321', userRole: 'MEMBER', group: singleMuted }), {
      allowed: true,
    });

    const officialGrp = {
      groupId: OFFICIAL_GROUP_ID,
      ownerId: '1',
      admins: ['1', '2', '3'],
      isOfficial: true,
      onlyAdminChat: true,
      mutedIds: [],
      allowedIds: ['482913'],
    };
    assert.deepEqual(canSendInGroup({ userId: '1', userRole: 'OWNER', group: officialGrp }), { allowed: true });
    assert.deepEqual(canSendInGroup({ userId: '2', userRole: 'TANGAN_KANAN', group: officialGrp }), { allowed: true });
    assert.deepEqual(canSendInGroup({ userId: '3', userRole: 'TANGAN_KIRI', group: officialGrp }), { allowed: true });
    assert.deepEqual(canSendInGroup({ userId: '482913', userRole: 'MEMBER', group: officialGrp }), {
      allowed: false,
      reason: 'official_only',
    });
  });

  it('ignores non-commands and malformed bot commands', () => {
    assert.equal(parseGroupBotCommand('hello .menu'), null);
    assert.equal(parseGroupBotCommand('.brat'), null);
    assert.equal(parseGroupBotCommand('.darktp   '), null);
    assert.equal(parseGroupBotCommand('.ho abc'), null);
    assert.equal(parseGroupBotCommand('.ad'), null);
    assert.equal(parseGroupBotCommand('.ooa'), null);
    assert.equal(parseGroupBotCommand('.uooa maybe'), null);
    assert.equal(parseGroupBotCommand('.unknown foo'), null);
  });

  it('assigns dedicated ID 0 to the Group Guard Bot and lists ID 0 in all 9 menu commands', () => {
    assert.equal(SYSTEM_BOT_ID, '0');

    const idAdmin = buildBotMenuText('id', false);
    assert.match(idAdmin, /Khusus Owner & Admin/);
    assert.match(idAdmin, /ID 0/);
    for (const cmd of ['.BRAT', '.DARKTP', '.HO ID', '.AD ID', '.ADM ID', '.RADM ID', '.RGB GB', '.OOA', '.UOOA', '.RAC']) {
      assert.equal(idAdmin.includes(cmd), true, `missing ${cmd}`);
    }

    const enAll = buildBotMenuText('en', true);
    assert.match(enAll, /All Members/);
    assert.match(enAll, /BOT ID 0/);
    assert.equal(enAll.includes('.RAC'), true);
  });
});

describe('XZChat avatar frame RBAC locks & TEAM_META privacy', () => {
  it('includes 16 frame entries (none + 3 exclusive + 12 crownless Cowo/Cewe member frames)', () => {
    assert.equal(AVATAR_FRAMES.length, 16);
    const memberFrames = AVATAR_FRAMES.filter((f) => f.category === 'member');
    assert.equal(memberFrames.length, 12);
    assert.equal(memberFrames.filter((f) => f.gender === 'cowo').length, 6);
    assert.equal(memberFrames.filter((f) => f.gender === 'cewe').length, 6);
    assert.equal(memberFrames.every((f) => !f.hasCrown), true);
    assert.equal(AVATAR_FRAMES.filter((f) => f.exclusiveRole === 'OWNER').length, 1);
    assert.equal(AVATAR_FRAMES.filter((f) => f.exclusiveRole === 'TEAM_HAND').length, 2);
  });

  it('strictly locks Royal Gold to OWNER and Elite Blue/Red to TANGAN_KANAN/TANGAN_KIRI', () => {
    assert.equal(canUseAvatarFrame('OWNER', 'royal_gold'), true);
    assert.equal(canUseAvatarFrame('OWNER', 'elite_blue'), false);
    assert.equal(canUseAvatarFrame('OWNER', 'elite_red'), false);
    assert.equal(canUseAvatarFrame('OWNER', 'cyber_cyan'), true);
    assert.equal(canUseAvatarFrame('OWNER', 'none'), true);

    assert.equal(canUseAvatarFrame('TANGAN_KANAN', 'elite_blue'), true);
    assert.equal(canUseAvatarFrame('TANGAN_KANAN', 'elite_red'), true);
    assert.equal(canUseAvatarFrame('TANGAN_KANAN', 'royal_gold'), false);
    assert.equal(canUseAvatarFrame('TANGAN_KANAN', 'emerald_aura'), true);

    assert.equal(canUseAvatarFrame('TANGAN_KIRI', 'elite_blue'), true);
    assert.equal(canUseAvatarFrame('TANGAN_KIRI', 'elite_red'), true);
    assert.equal(canUseAvatarFrame('TANGAN_KIRI', 'royal_gold'), false);

    assert.equal(canUseAvatarFrame('MEMBER', 'royal_gold'), false);
    assert.equal(canUseAvatarFrame('MEMBER', 'elite_blue'), false);
    assert.equal(canUseAvatarFrame('MEMBER', 'elite_red'), false);
    assert.equal(canUseAvatarFrame('MEMBER', 'cyber_cyan'), true);
    assert.equal(canUseAvatarFrame('MEMBER', 'aurora_prism'), true);
    assert.equal(canUseAvatarFrame('MEMBER', 'none'), true);
  });

  it('falls back to role default when unauthorized frame is requested', () => {
    assert.equal(resolveEffectiveAvatarFrame('MEMBER', 'royal_gold'), 'none');
    assert.equal(resolveEffectiveAvatarFrame('MEMBER', 'elite_blue'), 'none');
    assert.equal(resolveEffectiveAvatarFrame('OWNER', 'elite_red'), 'royal_gold');
    assert.equal(resolveEffectiveAvatarFrame('OWNER', 'cyber_cyan'), 'cyber_cyan');
    assert.equal(resolveEffectiveAvatarFrame('TANGAN_KANAN', 'royal_gold'), 'elite_blue');
    assert.equal(resolveEffectiveAvatarFrame('TANGAN_KIRI', 'royal_gold'), 'elite_red');
  });

  it('does not leak real Team login usernames in client TEAM_META', () => {
    const serialized = JSON.stringify(TEAM_META).toUpperCase();
    assert.equal(serialized.includes('XZURE'), false);
    assert.equal(serialized.includes('"BLUE"'), false);
    assert.equal(serialized.includes('"RED"'), false);
  });
});

describe('XZChat privacy ID hiding, chat themes, and stories catalogs', () => {
  it('identifies privileged Team IDs 1, 2, 3 as hidden from regular member search', () => {
    assert.equal(isHiddenTeamId('1'), true);
    assert.equal(isHiddenTeamId('2'), true);
    assert.equal(isHiddenTeamId('3'), true);
    assert.equal(isHiddenTeamId('0'), false);
    assert.equal(isHiddenTeamId('482913'), false);
    assert.equal(isHiddenTeamId('12345678'), false);
  });

  it('exposes 8 chat bubble color themes, 12 story filters, and 9 music options (none + 8 tracks)', () => {
    assert.equal(CHAT_COLOR_THEMES.length, 8);
    assert.equal(new Set(CHAT_COLOR_THEMES.map((t) => t.id)).size, 8);
    assert.equal(STORY_FILTERS.length, 12);
    assert.equal(new Set(STORY_FILTERS.map((f) => f.id)).size, 12);
    assert.equal(STORY_MUSIC_TRACKS.length, 9);
    assert.equal(STORY_MUSIC_TRACKS.some((m) => m.id === 'none'), true);
  });
});

