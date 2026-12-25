// Snippets that come with the built-in themes (generated from the notebauer Library's snippets/ folder;
// themes.test.ts checks they match it). Each is scoped to its theme, so it only shows while that theme is on.
import type { ThemeSnippet } from './themes.ts';

function skyline(id: string, brass: string): ThemeSnippet {
  return {
    name: 'Skyline', description: 'A stepped Art Deco spire and a fine brass rule beneath the title.',
    css: `:root[data-appearance="${id}"] :is(#live-editor, .side-card-body) .nb-heading-1 {
  --spire: linear-gradient(${brass}, ${brass});
  padding-bottom: 17px;
  background:
    var(--spire) left 12px bottom 1px / 1px 13px no-repeat,
    var(--spire) left 10px bottom 1px / 5px 9px no-repeat,
    var(--spire) left 8px bottom 1px / 9px 6px no-repeat,
    var(--spire) left 5px bottom 1px / 15px 3px no-repeat,
    linear-gradient(90deg, ${brass}, transparent 70%) left bottom / 100% 1px no-repeat;
}`,
  };
}

function neon(id: string, violet: string, pink: string, cyan: string): ThemeSnippet {
  const scope = `:root[data-appearance="${id}"] :is(#live-editor, .side-card-body)`;
  return {
    name: 'Neon', description: 'A violet, pink and cyan light beneath the title and a soft glow under links.',
    css: `${scope} .nb-heading-1 {
  padding-bottom: .32em;
  background:
    linear-gradient(90deg, ${violet}, ${pink} 48%, ${cyan} 82%, transparent) left bottom 2px / min(13em, 85%) 2px no-repeat,
    radial-gradient(ellipse at 50% 100%, color-mix(in srgb, ${pink} 16%, transparent), transparent 70%) left bottom / min(13em, 85%) .65em no-repeat;
}
${scope} .nb-link {
  text-decoration-color: ${pink};
  text-underline-offset: 3px;
  text-shadow: 0 0 7px color-mix(in srgb, ${violet} 24%, transparent);
}`,
  };
}

export const BUILTIN_THEME_SNIPPETS: Record<string, ThemeSnippet[]> = {
  'new-york': [skyline('new-york', '#A47D40')],
  'new-york-night': [skyline('new-york-night', '#D9AE69')],
  'notebauer': [
    { name: "Press", description: "The title over a faint brick hairline that fades out. Nothing else.", file: "notebauer-press.css",
      css: "/* Notebauer Press: a CSS snippet that comes with the Notebauer theme.\n *\n * It is on while Notebauer is the theme; switch it off in Settings ▸ Themes. Every rule starts with\n * :root[data-appearance=\"notebauer\"], so with any other theme it does nothing.\n *\n * The title over a faint brick hairline that fades out. Nothing else.\n */\n\n:root[data-appearance=\"notebauer\"] :is(#live-editor, .side-card-body) .nb-heading-1 {\n  padding-bottom: .25em;\n  border-bottom: 1px solid transparent;\n  border-image: linear-gradient(90deg, color-mix(in srgb, #874335 45%, transparent), transparent 55%) 1;\n}\n" },
  ],
  'oxford': [
    { name: "Book", description: "Book type, a small cobalt flower under the title and a fine rule beside quotations.", file: "moscow-book.css",
      css: "/* Moscow Book: a CSS snippet that comes with the Moscow theme.\n *\n * It is on while Moscow is the theme; switch it off in Settings ▸ Themes. Every rule starts with\n * :root[data-appearance=\"oxford\"], so with any other theme it does nothing.\n *\n * Book type, a small cobalt flower under the title and a fine rule beside quotations.\n */\n\n:root[data-appearance=\"oxford\"] :is(#live-editor, .side-card-body) .cm-editor:not(.nb-source-mode) .cm-scroller { font-family: \"Iowan Old Style\", Charter, Palatino, Georgia, serif; line-height: 1.62; }\n:root[data-appearance=\"oxford\"] :is(#live-editor, .side-card-body) .nb-heading { font-weight: 600; }\n:root[data-appearance=\"oxford\"] :is(#live-editor, .side-card-body) .nb-heading-1 { font-size: 1.5em; font-weight: 600;\n  padding-bottom: 16px;\n  background-image: radial-gradient(ellipse 3px 1.8px at 3px calc(100% - 6px), color-mix(in srgb, #1747A6 55%, transparent) 72%, transparent 100%),\n    radial-gradient(ellipse 3px 1.8px at 11px calc(100% - 6px), color-mix(in srgb, #1747A6 55%, transparent) 72%, transparent 100%),\n    radial-gradient(ellipse 1.8px 3px at 7px calc(100% - 2px), color-mix(in srgb, #1747A6 55%, transparent) 72%, transparent 100%),\n    radial-gradient(ellipse 1.8px 3px at 7px calc(100% - 10px), color-mix(in srgb, #1747A6 55%, transparent) 72%, transparent 100%),\n    linear-gradient(90deg, transparent 19px, color-mix(in srgb, #1747A6 55%, transparent) 19px, transparent 62%);\n  background-size: auto, auto, auto, auto, 100% 1px;\n  background-position: left bottom, left bottom, left bottom, left bottom, left bottom 5px;\n  background-repeat: no-repeat;\n}\n:root[data-appearance=\"oxford\"] :is(#live-editor, .side-card-body) .nb-quote { padding-left: .6em; border-left: 1px solid color-mix(in srgb, #1747A6 25%, transparent); }\n:root[data-appearance=\"oxford\"] :is(#live-editor, .side-card-body) .nb-link { text-decoration-thickness: 1px; text-underline-offset: 3px; }\n" },
  ],
  'quartz': [
    { name: "Meander", description: "Titles lettered like an inscription, over a small Greek key that runs out into a honey line.", file: "athens-meander.css",
      css: "/* Athens Meander: a CSS snippet that comes with the Athens theme.\n *\n * It is on while Athens is the theme; switch it off in Settings ▸ Themes. Every rule starts with\n * :root[data-appearance=\"quartz\"], so with any other theme it does nothing.\n *\n * Titles lettered like an inscription, over a small Greek key that runs out into a honey line.\n */\n\n:root[data-appearance=\"quartz\"] :is(#live-editor, .side-card-body) .cm-editor:not(.nb-source-mode) .nb-heading { font-family: Optima, Candara, \"Gill Sans\", \"Noto Sans\", sans-serif; }\n:root[data-appearance=\"quartz\"] :is(#live-editor, .side-card-body) .nb-heading-1 { font-size: 1.7em; font-weight: 600; padding-bottom: 18px;\n  background: url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='48' height='8' fill='none' stroke='%23B08A45'%3E%3Cpath d='M0.5 7.5V.5h8v5h-5v-2.5h2.5M12.5 7.5V.5h8v5h-5v-2.5h2.5M24.5 7.5V.5h8v5h-5v-2.5h2.5M36.5 7.5V.5h8v5h-5v-2.5h2.5M0 7.5h48'/%3E%3C/svg%3E\") left bottom 3px / 48px 8px no-repeat,\n    linear-gradient(90deg, #B08A45, transparent) left 48px bottom 3px / 45% 1px no-repeat;\n}\n:root[data-appearance=\"quartz\"] :is(#live-editor, .side-card-body) .nb-link { text-decoration-color: color-mix(in srgb, #B08A45 60%, transparent); text-underline-offset: 3px; }\n" },
  ],
  'ito': [neon('ito', '#7133C5', '#D62C98', '#008CA9')],
  'notebauer-night': [
    { name: "Press", description: "The title over a faint icy-blue hairline that fades out. Nothing else.", file: "notebauer-night-press.css",
      css: "/* Notebauer Night Press: a CSS snippet that comes with the Notebauer Night theme.\n *\n * It is on while Notebauer Night is the theme; switch it off in Settings ▸ Themes. Every rule starts with\n * :root[data-appearance=\"notebauer-night\"], so with any other theme it does nothing.\n *\n * The title over a faint icy-blue hairline that fades out. Nothing else.\n */\n\n:root[data-appearance=\"notebauer-night\"] :is(#live-editor, .side-card-body) .nb-heading-1 {\n  padding-bottom: .25em;\n  border-bottom: 1px solid transparent;\n  border-image: linear-gradient(90deg, color-mix(in srgb, #A4C8F5 40%, transparent), transparent 55%) 1;\n}\n" },
  ],
  'oxford-night': [
    { name: "Book", description: "Book type, a small cobalt flower under the title and a fine rule beside quotations.", file: "moscow-night-book.css",
      css: "/* Moscow Night Book: a CSS snippet that comes with the Moscow Night theme.\n *\n * It is on while Moscow Night is the theme; switch it off in Settings ▸ Themes. Every rule starts with\n * :root[data-appearance=\"oxford-night\"], so with any other theme it does nothing.\n *\n * Book type, a small cobalt flower under the title and a fine rule beside quotations.\n */\n\n:root[data-appearance=\"oxford-night\"] :is(#live-editor, .side-card-body) .cm-editor:not(.nb-source-mode) .cm-scroller { font-family: \"Iowan Old Style\", Charter, Palatino, Georgia, serif; line-height: 1.62; }\n:root[data-appearance=\"oxford-night\"] :is(#live-editor, .side-card-body) .nb-heading { font-weight: 600; }\n:root[data-appearance=\"oxford-night\"] :is(#live-editor, .side-card-body) .nb-heading-1 { font-size: 1.5em; font-weight: 600;\n  padding-bottom: 16px;\n  background-image: radial-gradient(ellipse 3px 1.8px at 3px calc(100% - 6px), color-mix(in srgb, #93BBFF 55%, transparent) 72%, transparent 100%),\n    radial-gradient(ellipse 3px 1.8px at 11px calc(100% - 6px), color-mix(in srgb, #93BBFF 55%, transparent) 72%, transparent 100%),\n    radial-gradient(ellipse 1.8px 3px at 7px calc(100% - 2px), color-mix(in srgb, #93BBFF 55%, transparent) 72%, transparent 100%),\n    radial-gradient(ellipse 1.8px 3px at 7px calc(100% - 10px), color-mix(in srgb, #93BBFF 55%, transparent) 72%, transparent 100%),\n    linear-gradient(90deg, transparent 19px, color-mix(in srgb, #93BBFF 55%, transparent) 19px, transparent 62%);\n  background-size: auto, auto, auto, auto, 100% 1px;\n  background-position: left bottom, left bottom, left bottom, left bottom, left bottom 5px;\n  background-repeat: no-repeat;\n}\n:root[data-appearance=\"oxford-night\"] :is(#live-editor, .side-card-body) .nb-quote { padding-left: .6em; border-left: 1px solid color-mix(in srgb, #93BBFF 25%, transparent); }\n:root[data-appearance=\"oxford-night\"] :is(#live-editor, .side-card-body) .nb-link { text-decoration-thickness: 1px; text-underline-offset: 3px; }\n" },
  ],
  'quartz-night': [
    { name: "Meander", description: "Titles lettered like an inscription, over a small Greek key that runs out into a honey line.", file: "athens-night-meander.css",
      css: "/* Athens Night Meander: a CSS snippet that comes with the Athens Night theme.\n *\n * It is on while Athens Night is the theme; switch it off in Settings ▸ Themes. Every rule starts with\n * :root[data-appearance=\"quartz-night\"], so with any other theme it does nothing.\n *\n * Titles lettered like an inscription, over a small Greek key that runs out into a honey line.\n */\n\n:root[data-appearance=\"quartz-night\"] :is(#live-editor, .side-card-body) .cm-editor:not(.nb-source-mode) .nb-heading { font-family: Optima, Candara, \"Gill Sans\", \"Noto Sans\", sans-serif; }\n:root[data-appearance=\"quartz-night\"] :is(#live-editor, .side-card-body) .nb-heading-1 { font-size: 1.7em; font-weight: 600; padding-bottom: 18px;\n  background: url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='48' height='8' fill='none' stroke='%23C9A35F'%3E%3Cpath d='M0.5 7.5V.5h8v5h-5v-2.5h2.5M12.5 7.5V.5h8v5h-5v-2.5h2.5M24.5 7.5V.5h8v5h-5v-2.5h2.5M36.5 7.5V.5h8v5h-5v-2.5h2.5M0 7.5h48'/%3E%3C/svg%3E\") left bottom 3px / 48px 8px no-repeat,\n    linear-gradient(90deg, #C9A35F, transparent) left 48px bottom 3px / 45% 1px no-repeat;\n}\n:root[data-appearance=\"quartz-night\"] :is(#live-editor, .side-card-body) .nb-link { text-decoration-color: color-mix(in srgb, #C9A35F 60%, transparent); text-underline-offset: 3px; }\n" },
  ],
  'ito-night': [neon('ito-night', '#B67AFF', '#FF55CA', '#51E5FF')],
};
