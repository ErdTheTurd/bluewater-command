/** /help rows. Keep in sync with every shipped slash command. */

export interface HelpEntry {
  label: string;
  fill: string;
  desc: string;
}

export const HELP_COMMANDS: readonly HelpEntry[] = [
  {
    label: '/god-mode [on|off]',
    fill: '/god-mode',
    desc: 'Cannot die, rapid fire, unlimited pathing missiles, strike chart. Burns foes in range. Spares escorts and friendlies.',
  },
  {
    label: '/angel [on|off]',
    fill: '/angel',
    desc: '2.2x hull, 35% less damage, slow repair, faster, 1.6x damage, extra missiles. Still killable. Turns god off.',
  },
  {
    label: '/autodrive [on|off]',
    fill: '/autodrive',
    desc: 'With god on, hunts supply drops on its own.',
  },
  {
    label: '/friendly [on|off]',
    fill: '/friendly',
    desc: 'Your weapons and rams skip friendlies.',
  },
  {
    label: '/ghost [on|off]',
    fill: '/ghost',
    desc: 'Pass through islands and units. AI and homing ignore you.',
  },
  {
    label: '/speed [0.5-5x]',
    fill: '/speed',
    desc: 'Set speed. Try /speed 2.5 or /speed reset.',
  },
  {
    label: '/size [0.4-3x]',
    fill: '/size',
    desc: 'Scale hull and hitbox. Try /size 2 or /size reset.',
  },
  {
    label: '/give coins [amount]',
    fill: '/give coins',
    desc: 'Add shop coins. Shorthand like 10m works.',
  },
  {
    label: '/tp [leader] · /tp here [name]',
    fill: '/tp',
    desc: 'Chart: tap water to warp. /tp leader near the top navy. /tp here pulls units to you.',
  },
  {
    label: '/magnet [on|off]',
    fill: '/magnet',
    desc: 'Pull nearby supply crates.',
  },
  {
    label: '/freeze',
    fill: '/freeze',
    desc: 'Freeze enemies 10 s. Spares friendlies.',
  },
  {
    label: '/fleet [on|off]',
    fill: '/fleet',
    desc: 'Three small escorts that fire when you fire. Also /clone.',
  },
  {
    label: '/weather [calm|storm|whirlpool]',
    fill: '/weather',
    desc: 'Calm seas, storm gusts, or whirlpools that sling units and curve shots.',
  },
  {
    label: '/wind [flip|n|ne|e|se|s|sw|w|nw|calm|gale|auto]',
    fill: '/wind',
    desc: 'Flip wind, set a heading, calm, gale, or auto.',
  },
  {
    label: '/nuke',
    fill: '/nuke',
    desc: 'Strike every enemy. You, escorts, and friendlies are spared. Also /nukeall.',
  },
  {
    label: '/icbm',
    fill: '/icbm',
    desc: 'Chart lock and launch one missile. Unlimited in god. Else buy 5 for 1M coins.',
  },
  {
    label: '/mines [1-8|clear]',
    fill: '/mines',
    desc: 'Lay naval mines astern (3 default). Arm after a moment. Never hurt you or friendlies.',
  },
  {
    label: '/swap [name]',
    fill: '/swap',
    desc: 'Trade places with a unit. Nearest, or the leader if none close.',
  },
  {
    label: '/boss [off]',
    fill: '/boss',
    desc: 'Summon the boss group ahead. /boss off sends it away. Also rises about a minute in.',
  },
  {
    label: '/guns [1-20]',
    fill: '/guns',
    desc: 'Rounds per salvo. /guns reset for default.',
  },
  {
    label: '/help',
    fill: '/help',
    desc: 'List every command.',
  },
];
