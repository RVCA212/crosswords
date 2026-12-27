export type PuzzleSpec = {
  title: string;
  subtitle: string;
  difficulty: string;
  rows: string[];
  across: Record<number, string>;
  down: Record<number, string>;
};

export const puzzleSpecs: PuzzleSpec[] = [
  {
    title: 'Rise and Shine',
    subtitle: 'Start with a few breakfast-table clues.',
    difficulty: 'Warm-up',
    rows: ['SAT##', 'AGO##', 'YEAST', '##SEA', '##TEN'],
    across: {
      1: 'Took a seat at the table.',
      4: '“I set the timer an hour ___.”',
      5: 'The little kitchen helper that makes bread dough rise.',
      8: 'Sounds like 6 Down, but much wetter.',
      9: 'How many seconds you count down from on New Year’s Eve.',
    },
    down: {
      1: 'Speak, or have a ___ in the matter.',
      2: 'What the candles on a birthday cake can tell you.',
      3: 'Bread that pops up golden and ready for butter.',
      6: 'Notice with your eyes.',
      7: 'Light brown, like a sandy beach.',
    },
  },
  {
    title: 'On the Air',
    subtitle: 'Tune in for clues with a second meaning.',
    difficulty: 'Tricky',
    rows: ['##MORE', '#PANEL', 'SERIES', 'PAROLE', 'ICONS#', 'NEWS##'],
    across: {
      1: 'What a good cliffhanger leaves you wanting.',
      5: 'A group of judges, or a section of a comic strip.',
      6: 'A show in episodes, or the World ___ in baseball.',
      7: 'Early release that comes with conditions.',
      8: 'Famous figures, or little pictures you tap on a phone.',
      9: 'What’s making headlines.',
    },
    down: {
      1: 'What a bone has at heart.',
      2: 'They bring tears without a sad scene.',
      3: 'Film spools, or short videos you scroll through.',
      4: '“What ___ is on?” asks a viewer with a remote.',
      5: 'What the neighbors want after you turn up the volume.',
      6: 'Rotate, or put a flattering slant on a story.',
    },
  },
  {
    title: 'Campfire Stories',
    subtitle: 'Stay sharp after dark. A few clues take the scenic route.',
    difficulty: 'Expert',
    rows: ['##CODE#', '##OPERA', 'LANTERN', 'IDS#POT', 'SMOKERS', 'TILES##', '#TENT##'],
    across: {
      1: 'A system that lets dots and dashes do the talking.',
      5: 'A story told from a stage, mostly in song.',
      7: 'A light with a handle for when the woods go dark.',
      9: 'Cards that prove who you are, for short.',
      10: 'Round vessel that can hang over the fire and hold dinner.',
      11: 'Barbecue rigs that cook low and slow.',
      13: 'The small pieces of a mosaic.',
      14: 'A room you can fold up and carry home.',
    },
    down: {
      1: 'Comfort someone after a scary story.',
      2: 'Choose (often followed by “for”).',
      3: 'Like the part of the forest farthest from its edge.',
      4: 'What an eraser helps undo.',
      6: 'Picnic guests who didn’t wait for an invitation.',
      7: 'Make one before packing, so the marshmallows aren’t left behind.',
      8: 'Own up to eating the last marshmallow.',
      12: '“Beyond my ___” (outside what I know).',
    },
  },
];
