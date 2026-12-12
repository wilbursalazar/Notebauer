module.exports.onload = async nb => {
  await nb.templates.add({
    id: 'compare', name: 'Compare sources', kind: 'research',
    markdown: `# Question under review

## First source

Author, work and page:

>

## Second source

Author, work and page:

>

## Where the evidence differs


## What I can conclude

`,
  });
  await nb.templates.add({
    id: 'recall', name: 'Recall practice', kind: 'research',
    markdown: `# Study topic

Source and page:

## Questions

Q:
A:

Q:
A:

## What I missed

`,
  });
  await nb.templates.add({
    id: 'decision', name: 'Decision record', kind: 'quick',
    markdown: `# Decision

Date and participants:

## What we chose


## Why we ruled out the alternative


## When to reconsider


## Next action

- [ ]
`,
  });
  await nb.templates.add({
    id: 'weekly', name: 'Weekly review', kind: 'quick',
    markdown: `# Week beginning

## What changed this week


## What to carry forward


## What to stop doing


## First action next week

- [ ]
`,
  });
};
