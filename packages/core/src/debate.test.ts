// Ported from Swift: Tests/Debate, Tests/DebateIDs and Tests/DebateHierarchy (notebauer 1.14.2).
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  addCardId, addDebateProject, addDebateRelated, canSetDebatePrimary, debateDisplayName, debateFilename, debateParentId,
  debateProjects, debateProjectsForCard, DebateHierarchy, parseDebate, prepareDebateCard, prepareDebateChild,
  removeDebateProject, removeDebateRelated, setDebatePrimary, setDebateRole, setDebateStance, suggestDebateChildId,
  suggestDebateId, validDebatePath, type DebateCard, type DebateRole, type DebateSnapshot,
} from './debate.ts';
import { cardId } from './text.ts';

const ok = <T>(value: T | null): T => { assert.notEqual(value, null); return value as T; };

test('debate notes: roles, projects, primary and related links, safe edits', () => {
  for (const role of ['evidence', 'objection', 'argument', 'reply'] as DebateRole[]) {
    const original = '# Connected note\n';
    const marked = ok(setDebateRole(role, original));
    assert.ok(parseDebate(marked).role === role && marked.startsWith(original), 'typed connected notes keep their Markdown');
  }
  const note = '# A claim\n\nResearch and evidence.\n';
  const aff = ok(setDebateRole('aff', note));
  assert.ok(aff.startsWith(note));
  assert.ok(parseDebate(aff).role === 'aff' && parseDebate(aff).valid);
  const changed = ok(setDebateRole('def', aff));
  assert.ok(parseDebate(changed).role === 'def' && !changed.includes('debate=aff'));
  const project1 = ok(addDebateProject('Debates/First', changed));
  const project2 = ok(addDebateProject('Debates/Second', project1));
  assert.deepEqual(parseDebate(project2).projects.map(item => item.path), ['Debates/First', 'Debates/Second']);
  assert.equal(addDebateProject('debates/FIRST', project2), null);
  assert.equal(removeDebateProject('Debates/First', project2), project1.replace('Debate project: [[Debates/First]]\n', '') + 'Debate project: [[Debates/Second]]\n');
  const child = '# Evidence\n\nOne source, several arguments.\n';
  const primary = ok(setDebatePrimary('Claims/AFF-01', 'supports premise 1', child));
  const linked = ok(addDebateRelated('Claims/AFF-03', 'context', primary));
  const info = parseDebate(linked);
  assert.ok(info.valid);
  assert.deepEqual(info.primary, { path: 'Claims/AFF-01', explanation: 'supports premise 1' });
  assert.deepEqual(info.related, [{ path: 'Claims/AFF-03', explanation: 'context' }]);
  assert.equal(addDebateRelated('claims/aff-01', 'duplicate', linked), null, 'primary cannot also be related');
  assert.equal(addDebateRelated('CLAIMS/aff-03', 'duplicate', linked), null, 'duplicate related refused');
  assert.equal(setDebatePrimary('Claims/AFF-03', '', linked), null, 'cannot silently discard a related connection');
  const reassigned = ok(setDebatePrimary('Claims/DEF-01', 'responds to', linked));
  assert.ok(parseDebate(reassigned).primary?.path === 'Claims/DEF-01' && parseDebate(reassigned).related.length === 1);
  assert.equal(setDebatePrimary(null, '', reassigned), null, 'primary stays while related links remain');
  const removedRelated = ok(removeDebateRelated('Claims/AFF-03', reassigned));
  assert.equal(setDebatePrimary(null, '', removedRelated), child, 'removing relationships preserves the note');
  assert.equal(addDebateRelated('Claims/AFF-03', '', child), null, 'related parent needs a primary');
  assert.equal(setDebatePrimary('Claims/AFF-01', '<!-- unfinished', child), null, 'no unfinished HTML comment');
  assert.equal(setDebatePrimary(null, '', 'Primary parent: [[A]]\n---\nplain text\n'), null, 'no unfinished frontmatter');
  const orphan = child + 'Related parent: [[Claims/AFF-03]] — context\n';
  assert.ok(parseDebate(orphan).valid && removeDebateRelated('Claims/AFF-03', orphan) === child);
  assert.notEqual(setDebatePrimary('Claims/AFF-01', '', orphan), null);
  for (const path of ['', '../outside', 'a/../secret', '/absolute', 'a//b', 'bad#heading', 'bad|alias', 'bad]bracket', 'bad\\path', 'bad\npath']) {
    assert.ok(!validDebatePath(path) && addDebateRelated(path, '', child) === null, `unsafe path: ${path}`);
  }
  for (const unsafe of [
    '<!-- cardify:debate=aff -->\n<!-- cardify:debate=def -->\n',
    'Primary parent: [[A]]\nPrimary parent: [[B]]\n',
    'Primary parent: [[A]]\nRelated parent: [[a]]\n',
    'Related parent: [[A]]\nRelated parent: [[a]]\n',
    'Debate project: [[Project]]\nDebate project: [[project]]\n',
    'Primary parent: broken link\n',
    '<!-- cardify:debate=unknown -->\n',
  ]) {
    assert.ok(!parseDebate(unsafe).valid, unsafe);
    assert.equal(setDebateRole('aff', unsafe), null);
  }
  const fenced = '# Note\n\n```md\n<!-- cardify:debate=def -->\nPrimary parent: [[Not a parent]]\n```\n\n    <!-- cardify:debate=aff -->\n';
  const fencedInfo = parseDebate(fenced);
  assert.ok(fencedInfo.valid && fencedInfo.role === null && fencedInfo.primary === null, 'fenced and indented examples are not metadata');
  assert.equal(setDebateRole('aff', '# note\n\n```\nunfinished\n'), null);
  const commented = '# Note\n<!--\nPrimary parent: [[Not a parent]]\n<!-- cardify:debate=def -->\n-->\n';
  assert.ok(parseDebate(commented).primary === null && parseDebate(commented).role === null);
  assert.equal(setDebateRole('aff', '# note\n<!-- unfinished\n'), null);
  assert.equal(setDebateRole('aff', '# note\n<!-- closed --> <!-- unfinished\n'), null);
  const frontmatter = '﻿---\r\n# comment\r\nsummary: |\r\n  ---\r\n  Primary parent: [[Not a parent]]\r\nPrimary parent: [[YAML value]]\r\n---\r\n# Title\r\nBody Café\r\n';
  const frontInfo = parseDebate(frontmatter);
  assert.ok(frontInfo.valid && frontInfo.primary === null, 'YAML frontmatter is ignored');
  const withParent = ok(setDebatePrimary('Claims/A', 'supports', frontmatter));
  assert.ok(withParent.startsWith(frontmatter), 'BOM, decomposed Unicode, text and CRLF are kept');
  assert.ok(!withParent.replaceAll('\r\n', '').includes('\n'), 'new lines follow CRLF');
  assert.equal(setDebateRole('aff', '---\r\n# not finished\r\n'), null);
  assert.equal(setDebatePrimary(null, '', '﻿Primary parent: [[Claims/A]]\r\n# Body\r\n'), '﻿# Body\r\n', 'removing the first relation keeps the BOM');
  assert.equal(removeDebateRelated('Claims/A', '# Title\r\nBody\nRelated parent: [[Claims/A]] — proof\r\nOther\n'), '# Title\r\nBody\nOther\n');
  for (const role of ['objection', 'evidence', 'argument', 'reply'] as DebateRole[]) {
    const legacy = ok(setDebatePrimary('Claims/A', '', ok(setDebateRole(role, '# Old note\n'))));
    const before = parseDebate(legacy);
    assert.ok(before.valid && before.explicitStance === null && before.primaryStance === null);
    assert.equal(setDebateStance(null, legacy), legacy);
    for (const stance of ['supports', 'challenges'] as const) {
      const updated = ok(setDebateStance(stance, legacy));
      const after = parseDebate(updated);
      assert.ok(after.valid && after.role === role && after.explicitStance === stance && after.primaryStance === stance);
      assert.deepEqual(after.primary, before.primary);
      assert.equal(setDebateStance(null, updated), legacy);
    }
  }
  const crlfNote = '﻿---\r\ncard_id: A\r\n---\r\n# Title\r\nPrimary parent: [[Claims/A]]\r\n';
  const support = ok(setDebateStance('supports', crlfNote));
  assert.ok(support.startsWith(crlfNote) && !support.replaceAll('\r\n', '').includes('\n'));
  const changedStance = ok(setDebateStance('challenges', support));
  assert.ok(parseDebate(changedStance).primaryStance === 'challenges' && !changedStance.includes('stance=supports'));
  assert.equal(parseDebate(ok(setDebatePrimary('claims/a', 'updated reason', support))).primaryStance, 'supports', 'same parent keeps its stance');
  const differentParent = ok(setDebatePrimary('Claims/B', '', support));
  assert.ok(parseDebate(differentParent).primaryStance === null && !differentParent.includes('cardify:stance='));
  const removedParent = ok(setDebatePrimary(null, '', support));
  assert.ok(parseDebate(removedParent).primary === null && !removedParent.includes('cardify:stance='));
  assert.ok(parseDebate('# Example\n\n```md\n<!-- cardify:stance=supports -->\n```\n').explicitStance === null);
  assert.ok(parseDebate('# Example\n<!--\n<!-- cardify:stance=supports -->\n-->\n').explicitStance === null);
  for (const invalid of ['<!-- cardify:stance=unknown -->\n', '<!-- cardify:stance=supports -->\n<!-- cardify:stance=challenges -->\n', '<!-- cardify:stance=supports\n']) {
    assert.ok(!parseDebate(invalid).valid && setDebateStance('supports', invalid) === null, invalid);
  }
  assert.equal(setDebateStance('supports', '# Unconnected\n'), null);
  const noParent = '# Unconnected\n<!-- cardify:stance=supports -->\n';
  assert.ok(parseDebate(noParent).explicitStance === 'supports' && parseDebate(noParent).primaryStance === null);
  const attached = ok(setDebatePrimary('Claims/New', '', noParent));
  assert.ok(parseDebate(attached).primaryStance === null && !attached.includes('cardify:stance='));
});

test('debate IDs: AFF/DEF series, child codes, filenames', () => {
  assert.equal(suggestDebateId('aff', []), 'AFF-01');
  assert.equal(suggestDebateId('def', ['aff-99']), 'NEG-01');
  assert.equal(suggestDebateId('aff', ['aff-01', 'AFF-03', 'AFF-02a']), 'AFF-04');
  assert.equal(suggestDebateId('def', ['def-1', 'DEF-0002']), 'NEG-03'); // negative points were DEF until 1.0.55; one count
  assert.equal(suggestDebateId('def', ['DEF-02', 'NEG-03-OB-01']), 'NEG-04');
  assert.equal(suggestDebateId('aff', ['AFF-01a']), 'AFF-02');
  assert.ok(suggestDebateId('project', []) === null && suggestDebateId('evidence', []) === null);
  const newAff = '# Idea\n\n<!-- cardify:debate=aff -->\n';
  const prepared = ok(prepareDebateCard(newAff, ['AFF-01']));
  assert.ok(cardId(prepared) === 'AFF-02' && prepared.includes(newAff));
  const explicit = '---\r\ncard_id: Custom-12\r\n---\r\n# Existing\r\n<!-- cardify:debate=def -->\r\n';
  assert.equal(prepareDebateCard(explicit, ['DEF-01']), explicit);
  const child = '# Evidence\n<!-- cardify:debate=evidence -->\n';
  assert.equal(prepareDebateCard(child, []), child);
  const project = '# Resolution\n<!-- cardify:debate=project -->\n';
  assert.equal(prepareDebateCard(project, []), project);
  assert.equal(prepareDebateCard('---\ncard_id: "unterminated\n---\n# Title\n<!-- cardify:debate=aff -->\n', []), null);
  assert.equal(prepareDebateCard('---\n# unterminated metadata\n', []), null);
  assert.equal(suggestDebateId('aff', ['AFF-01-OB-01-RE-01']), 'AFF-02');
  assert.equal(suggestDebateId('aff', ['AFF-01a-OB-01']), 'AFF-02');
  for (const [role, code] of [['objection', 'OB'], ['evidence', 'EV'], ['argument', 'AR'], ['reply', 'RE'], [null, 'NT']] as Array<[DebateRole | null, string]>) {
    assert.equal(suggestDebateChildId('AFF-01', role, []), `AFF-01-${code}-01`);
  }
  assert.equal(suggestDebateChildId('AFF-01', 'objection', ['aff-01-ob-01', 'AFF-01-OB-03-RE-01', 'AFF-01-EV-50']), 'AFF-01-OB-04');
  assert.equal(suggestDebateChildId('AFF-01-OB-01', 'reply', []), 'AFF-01-OB-01-RE-01');
  assert.equal(suggestDebateChildId('1.2', 'evidence', ['1x2-EV-09']), '1.2-EV-01');
  assert.ok(suggestDebateChildId('', 'reply', []) === null && suggestDebateChildId('bad\nID', 'reply', []) === null && suggestDebateChildId('AFF-01', 'aff', []) === null);
  assert.equal(suggestDebateChildId('AFF-01', 'reply', ['AFF-01-RE-999999999999999999999999']), null, 'overflow fails closed');
  const linked = ok(setDebatePrimary('AFF-01 Argument', '', ok(setDebateRole('objection', 'Point\n'))));
  const linkedPrepared = ok(prepareDebateChild(linked, 'AFF-01', ['AFF-01-OB-01']));
  assert.ok(cardId(linkedPrepared) === 'AFF-01-OB-02' && parseDebate(linkedPrepared).primary !== null);
  assert.equal(debateFilename('AFF-01-OB-02', 'A clear counterargument'), 'AFF-01-OB-02 A clear counterargument');
  assert.equal(prepareDebateChild('# no parent\n', 'AFF-01', []), null);
  const withCustom = ok(addCardId('Custom', linked));
  assert.equal(prepareDebateChild(withCustom, 'AFF-01', []), withCustom, 'an existing child ID is never rewritten');
  assert.equal(debateParentId('# imported\n', 'AFF-01-OB-01-RE-01 Nested.md'), 'AFF-01-OB-01-RE-01');
  assert.equal(debateParentId('---\ncard_id: Other-Child\n---\n', 'aff-01-ob-02 Renamed child.md'), 'Other-Child');
  // Swift's frontmatter for a note without one.
  assert.equal(addCardId('AFF-01', '# Point\n'), '---\ncard_id: "AFF-01"\n---\n\n# Point\n');
  assert.equal(addCardId('AFF-01', '---\nuid: x\n---\n# Point\n'), '---\nuid: x\ncard_id: "AFF-01"\n---\n# Point\n');
});

const card = (path: string, text: string): DebateCard => ({ path, title: path.split('/').pop()!, cardId: null, content: text });
const snap = (cards: DebateCard[], unreadable = 0): DebateSnapshot => ({ cards, unreadable });

test('debate hierarchy: projects, nested parents, related links, cycles, ambiguity', () => {
  const named = (title: string, id: string | null) => ({ title, cardId: id });
  assert.equal(debateDisplayName(named('A readable point', 'AFF-01')), 'AFF-01 · A readable point');
  assert.equal(debateDisplayName(named('AFF-01 A readable point', 'AFF-01')), 'AFF-01 A readable point');
  assert.equal(debateDisplayName(named('aff-01', 'AFF-01')), 'AFF-01');
  assert.equal(debateDisplayName(named('Readable without ID', null)), 'Readable without ID');
  assert.equal(debateDisplayName(named('', 'DEF-01')), 'DEF-01');

  const project1 = card('Debates/Resolution', '# Resolution\n<!-- cardify:debate=project -->\n');
  const project2 = card('Debates/Other', '# Other\n<!-- cardify:debate=project -->\n');
  const aff = card('Points/AFF', '# Affirmative\n<!-- cardify:debate=aff -->\nDebate project: [[Debates/Resolution]]\nDebate project: [[Debates/Other]]\n');
  const def = card('Points/DEF', '# Defensive\n<!-- cardify:debate=def -->\nDebate project: [[Debates/Resolution]]\n');
  const unused = card('Points/Unassigned', '# Independent\n<!-- cardify:debate=aff -->\n');
  const evidence = card('Research/Evidence', '# Evidence\n<!-- cardify:debate=evidence -->\nPrimary parent: [[Points/AFF]] — supports\nRelated parent: [[Points/DEF]] — responds\n');
  const argument = card('Research/Argument', '# Argument\nPrimary parent: [[Points/DEF]]\n');
  const unrelated = card('Research/Unrelated', '# Another note\n');
  const orphan = card('Research/Orphan', '# Orphan\nRelated parent: [[Points/DEF]]\n');
  const missing = card('Research/Missing', '# Missing\nPrimary parent: [[Points/No longer here]]\nRelated parent: [[Points/DEF]]\n');
  const invalid = card('Research/Invalid', 'Primary parent: [[Points/AFF]]\nPrimary parent: [[Points/DEF]]\n');
  const snapshot = snap([project1, project2, aff, def, unused, evidence, argument, unrelated, orphan, missing, invalid]);
  assert.deepEqual(debateProjects(snapshot).map(item => item.path), ['Debates/Other', 'Debates/Resolution']);
  const graph = DebateHierarchy.build(snapshot, project1.path);
  assert.equal(graph.project?.path, project1.path);
  assert.deepEqual(graph.aff.map(item => item.parent.path), [aff.path]);
  assert.deepEqual(graph.def.map(item => item.parent.path), [def.path]);
  assert.deepEqual(graph.aff[0].primary.map(item => item.path), [evidence.path]);
  assert.deepEqual(graph.def[0].primary.map(item => item.path), [argument.path]);
  assert.deepEqual(graph.def[0].related.map(item => item.path), [evidence.path]);
  assert.ok(graph.unresolved >= 3);
  const other = DebateHierarchy.build(snapshot, project2.path);
  assert.ok(other.aff.map(item => item.parent.path).join() === aff.path && other.def.length === 0);
  const unassigned = DebateHierarchy.build(snapshot, null);
  assert.ok(unassigned.project === null && unassigned.aff.map(item => item.parent.path).join() === unused.path);
  const gone = DebateHierarchy.build(snapshot, 'Debates/Gone');
  assert.ok(gone.project === null && !gone.aff.length && !gone.def.length && gone.unresolved > 0);
  const dup = card('Other/AFF', '# Collision\n');
  const ambiguous = card('Research/Ambiguous', '# Ambiguous\nPrimary parent: [[AFF]]\n');
  const collisions = snap([project1, aff, dup, ambiguous]);
  const collisionGraph = DebateHierarchy.build(collisions, project1.path);
  assert.ok(collisionGraph.aff[0]?.primary.length === 0 && collisionGraph.unresolved > 0, 'ambiguous bare names never resolve');
  const incomplete = DebateHierarchy.build(snap([project1, aff, card('Research/Bare', '# Bare\nPrimary parent: [[AFF]]\n')], 1), project1.path);
  assert.ok(incomplete.unreadable === 1 && incomplete.aff[0]?.primary.length === 0);
  const broken = card('Points/Broken', '# Broken\nPrimary parent: [[No such parent]]\n');
  const malformed = card('Points/Malformed', 'Primary parent: [[Points/AFF]]\nPrimary parent: [[Points/DEF]]\n');
  const unsafe = snap([project1, aff, def, broken, malformed]);
  assert.ok(!canSetDebatePrimary(unsafe, aff.path, broken));
  assert.ok(!canSetDebatePrimary(unsafe, aff.path, malformed));
  assert.deepEqual(debateProjectsForCard(unsafe, broken.path), []);
  assert.ok(!canSetDebatePrimary(collisions, aff.path, ambiguous));

  const objection = card('Research/Objection', '# Objection\n<!-- cardify:debate=objection -->\nPrimary parent: [[Research/Evidence]]\n');
  const reply = card('Research/Reply', '# Reply\n<!-- cardify:debate=reply -->\nPrimary parent: [[Research/Objection]]\nRelated parent: [[Points/DEF]]\n');
  const followup = card('Research/Followup', '# Further evidence\n<!-- cardify:debate=evidence -->\nPrimary parent: [[Research/Reply]]\n');
  const nestedSnapshot = snap([...snapshot.cards, objection, reply, followup]);
  const nested = DebateHierarchy.build(nestedSnapshot, project1.path);
  const first = nested.aff[0].primaryBranches[0];
  assert.equal(first.parent.path, evidence.path);
  const second = first.primaryBranches[0], third = second.primaryBranches[0], fourth = third.primaryBranches[0];
  assert.deepEqual([second.parent.path, third.parent.path, fourth.parent.path], [objection.path, reply.path, followup.path]);
  assert.ok(nested.def[0].related.some(item => item.path === reply.path));
  assert.equal(fourth.primaryBranches.length, 0);
  const visible = nested.visibleCards.map(item => item.path);
  assert.ok(visible.includes(followup.path) && visible.filter(path => path === evidence.path).length === 1);
  assert.deepEqual(debateProjectsForCard(nestedSnapshot, reply.path), [project2.path, project1.path]);
  assert.deepEqual(debateProjectsForCard(nestedSnapshot, project1.path), [project1.path]);
  assert.deepEqual(debateProjectsForCard(nestedSnapshot, aff.path), [project2.path, project1.path]);
  assert.ok(canSetDebatePrimary(nestedSnapshot, objection.path, def));
  assert.ok(!canSetDebatePrimary(nestedSnapshot, objection.path, objection));
  assert.ok(!canSetDebatePrimary(nestedSnapshot, evidence.path, followup), 'a descendant cannot become its ancestor\'s parent');
  assert.ok(canSetDebatePrimary(nestedSnapshot, def.path, reply), 'related cross-links are not ancestry');
  assert.ok(canSetDebatePrimary(nestedSnapshot, null, objection));
  assert.ok(!canSetDebatePrimary(nestedSnapshot, null, missing));
  const focusedProject = nested.focus(project1.path)!;
  assert.ok(!focusedProject.ancestors.length);
  assert.deepEqual(focusedProject.children.map(item => item.path), [aff.path, def.path]);
  const focusedReply = nested.focus(reply.path)!;
  assert.deepEqual(focusedReply.ancestors.map(item => item.path), [project1.path, aff.path, evidence.path, objection.path]);
  assert.ok(focusedReply.children.map(item => item.path).join() === followup.path && !focusedReply.related.length && !focusedReply.relatedOnly);
  const focusedDef = nested.focus(def.path)!;
  assert.ok(focusedDef.related.some(item => item.path === reply.path) && !focusedDef.children.some(item => item.path === reply.path));
  assert.ok(nested.focus('missing-card') === null && nested.focus(null) === null);
  const externalRoot = card('External/Root', '# Outside\n<!-- cardify:debate=def -->\n');
  const externalCard = card('External/Card', '# Outside child\nPrimary parent: [[External/Root]]\nRelated parent: [[Points/AFF]]\n');
  const crossFocus = DebateHierarchy.build(snap([project1, aff, externalRoot, externalCard]), project1.path).focus(externalCard.path)!;
  assert.ok(crossFocus.relatedOnly && !crossFocus.ancestors.length && !crossFocus.children.length);

  const cycleA = card('Cycle/A', '# A\n<!-- cardify:debate=aff -->\nDebate project: [[Debates/Resolution]]\nPrimary parent: [[Cycle/B]]\n');
  const cycleB = card('Cycle/B', '# B\n<!-- cardify:debate=objection -->\nPrimary parent: [[Cycle/A]]\n');
  const selfCycle = card('Cycle/Self', '# Self\nPrimary parent: [[Cycle/Self]]\n');
  const cycleSnapshot = snap([project1, cycleA, cycleB, selfCycle]);
  const cycleGraph = DebateHierarchy.build(cycleSnapshot, project1.path);
  assert.ok(cycleGraph.aff.length === 1 && cycleGraph.aff[0].primaryBranches.length === 0);
  assert.ok(cycleGraph.unresolved >= 3);
  assert.ok(!canSetDebatePrimary(cycleSnapshot, null, cycleA));
  assert.ok(!canSetDebatePrimary(cycleSnapshot, null, selfCycle));
  assert.deepEqual(debateProjectsForCard(cycleSnapshot, cycleB.path), []);

  const long = [project1, aff];
  let previous = aff.path;
  for (let index = 0; index < 256; index++) { long.push(card(`Deep/Card${index}`, `# Card ${index}\nPrimary parent: [[${previous}]]\n`)); previous = `Deep/Card${index}`; }
  let deep = DebateHierarchy.build(snap(long), project1.path).aff[0];
  for (let index = 0; index < 256; index++) {
    assert.ok(deep.primaryBranches.length === 1 && deep.primaryBranches[0].parent.path === `Deep/Card${index}`);
    deep = deep.primaryBranches[0];
  }
  assert.equal(deep.primaryBranches.length, 0);
});

test('debate cards on disk: resolution, AFF point, connected objection, like Swift', async () => {
  const { mkdtemp, readFile, rm, writeFile, mkdir } = await import('node:fs/promises');
  const { tmpdir } = await import('node:os');
  const path = await import('node:path');
  const { nodeFileSystem } = await import('./node/node-fs.ts');
  const { Drafts } = await import('./drafts.ts');
  const { Vault } = await import('./vault.ts');
  const { createDebateCard, debateSnapshot } = await import('./debate-cards.ts');
  const root = await mkdtemp(path.join(tmpdir(), 'notebauer-debate-'));
  try {
    // An imported point that has its ID only in its filename reserves AFF-01.
    await mkdir(path.join(root, 'Imported'));
    await writeFile(path.join(root, 'Imported', 'AFF-01 Old point.md'), '# Old point\n');
    const drafts = new Drafts(new Vault(await nodeFileSystem(root)));
    const resolution = await createDebateCard(drafts, { role: 'project', title: 'Grace is prior to works' });
    assert.equal(resolution.card.id, 'Debate/Grace is prior to works.md');
    assert.equal(parseDebate(resolution.text).role, 'project');
    assert.equal(cardId(resolution.text), null, 'a resolution gets no ID');
    const point = await createDebateCard(drafts, { role: 'aff', title: 'Ephesians 2', project: resolution.card.id });
    assert.equal(point.card.id, 'Debate/AFF-02 Ephesians 2.md');
    const saved = await readFile(path.join(root, 'Debate', 'AFF-02 Ephesians 2.md'), 'utf8');
    assert.match(saved, /^---\nuid: [a-z0-9]+\norientation: landscape\ncard_id: "AFF-02"\n---\n# Ephesians 2\n\nArgument:\n\nReasons:\n\nSource:\n\n<!-- cardify:debate=aff -->\nDebate project: \[\[Debate\/Grace is prior to works\]\]\n$/);
    const objection = await createDebateCard(drafts, { role: 'objection', title: 'James 2', parent: point.card.id, stance: 'challenges' });
    assert.equal(objection.card.id, 'Debate/AFF-02-OB-01 James 2.md');
    const info = parseDebate(objection.text);
    assert.deepEqual(info.primary, { path: 'Debate/AFF-02 Ephesians 2', explanation: '' });
    assert.equal(info.primaryStance, 'challenges');
    const snapshot = await debateSnapshot(drafts);
    const map = DebateHierarchy.build(snapshot, 'Debate/Grace is prior to works');
    assert.deepEqual(map.aff.map(branch => branch.parent.path), ['Debate/AFF-02 Ephesians 2']);
    assert.deepEqual(map.aff[0].primary.map(item => item.path), ['Debate/AFF-02-OB-01 James 2']);
    await assert.rejects(createDebateCard(drafts, { role: 'reply', title: 'x', parent: resolution.card.id }), /changed/);
  } finally { await rm(root, { recursive: true, force: true }); }
});

test('debate edits on disk: stance, related link, loop refused', async () => {
  const { mkdtemp, rm } = await import('node:fs/promises');
  const { tmpdir } = await import('node:os');
  const path = await import('node:path');
  const { nodeFileSystem } = await import('./node/node-fs.ts');
  const { Drafts } = await import('./drafts.ts');
  const { Vault } = await import('./vault.ts');
  const { createDebateCard, editDebateCard } = await import('./debate-cards.ts');
  const root = await mkdtemp(path.join(tmpdir(), 'notebauer-debate-edit-'));
  try {
    const drafts = new Drafts(new Vault(await nodeFileSystem(root)));
    const a = await createDebateCard(drafts, { role: 'aff', title: 'A' });
    const d = await createDebateCard(drafts, { role: 'def', title: 'D' });
    const child = await createDebateCard(drafts, { role: 'evidence', title: 'E', parent: a.card.id, stance: 'supports' });
    let text = await editDebateCard(drafts, child.card.id, { kind: 'stance', stance: 'challenges' });
    assert.equal(parseDebate(text).primaryStance, 'challenges');
    text = await editDebateCard(drafts, child.card.id, { kind: 'related', parent: d.card.id, explanation: 'also' });
    assert.deepEqual(parseDebate(text).related, [{ path: 'Debate/NEG-01 D', explanation: 'also' }]);
    await assert.rejects(editDebateCard(drafts, a.card.id, { kind: 'primary', parent: child.card.id }), /loop back/);
    await assert.rejects(editDebateCard(drafts, child.card.id, { kind: 'primary', parent: null }), /related parents first/);
  } finally { await rm(root, { recursive: true, force: true }); }
});
