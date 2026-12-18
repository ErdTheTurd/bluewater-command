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
    desc: 'You cannot die, fire faster, get unlimited pathing missiles, and open the strike chart. Nearby foes take burn damage. Escorts and friendlies are spared.',
  },
  {
    label: '/all-god-mode [on|off]',
    fill: '/all-god-mode',
    desc: 'Turns god mode on or off for every unit on your team, including human and AI teammates in your faction.',
  },
  {
    label: '/angel [on|off]',
    fill: '/angel',
    desc: 'Gives you a tougher hull, less damage taken, slow repair, more speed, stronger hits, and extra missiles. You can still be killed. Turns god mode off.',
  },
  {
    label: '/autodrive [on|off]',
    fill: '/autodrive',
    desc: 'Your unit drives itself, hunts supplies, clears and claims land, and talks on team radio. Works without god mode. Stays on across unit jumps until you turn it off.',
  },
  {
    label: '/all-auto-drive [on|off]',
    fill: '/all-auto-drive',
    desc: 'Turns autodrive on or off for every unit on your team so the whole navy can conquer and coordinate together.',
  },
  {
    label: 'Team radio',
    fill: '',
    desc: 'Type a message without a leading slash to talk on team radio. Autodrive teammates read it and can respond.',
  },
  {
    label: 'E · Board',
    fill: '',
    desc: 'Line up over a friendly carrier or island runway and press E to land, or throttle up to take off with a short speed boost. Neutral strips stay cold until someone claims the island. At a friendly pier, press E to load nearby tanks onto your ship or unload them ashore.',
  },
  {
    label: '/friendly [on|off]',
    fill: '/friendly',
    desc: 'Friendly fire is always off. Your side never hurts its own units.',
  },
  {
    label: '/ghost [on|off]',
    fill: '/ghost',
    desc: 'Pass through islands and units. AI and homing missiles ignore you.',
  },
  {
    label: '/speed [0.5-5x]',
    fill: '/speed',
    desc: 'Set your speed multiplier. Try /speed 2.5 or /speed reset.',
  },
  {
    label: '/size [0.4-3x]',
    fill: '/size',
    desc: 'Scale your hull and hitbox. Try /size 2 or /size reset.',
  },
  {
    label: '/give coins [amount]',
    fill: '/give coins',
    desc: 'Add shop coins. Shorthand like 10m works.',
  },
  {
    label: '/tp [leader] · /tp here [name]',
    fill: '/tp',
    desc: 'Opens a map so you can tap water to warp. /tp leader puts you near the top navy. /tp here pulls other units to you.',
  },
  {
    label: '/magnet [on|off]',
    fill: '/magnet',
    desc: 'Pull nearby supply crates toward you.',
  },
  {
    label: '/freeze',
    fill: '/freeze',
    desc: 'Freeze enemies for 10 seconds. Friendlies are spared.',
  },
  {
    label: '/fleet [on|off]',
    fill: '/fleet',
    desc: 'Spawn three small escorts that fire when you fire. Also works as /clone.',
  },
  {
    label: '/weather [calm|storm|whirlpool]',
    fill: '/weather',
    desc: 'Switch to calm seas, storm gusts, or whirlpools that sling units and curve shots.',
  },
  {
    label: '/wind [flip|n|ne|e|se|s|sw|w|nw|calm|gale|auto]',
    fill: '/wind',
    desc: 'Flip the wind, set a heading, calm it, make a gale, or return to auto.',
  },
  {
    label: '/nuke',
    fill: '/nuke',
    desc: 'Strike every enemy. You, escorts, and friendlies are spared. Also works as /nukeall.',
  },
  {
    label: '/all-nuke',
    fill: '/all-nuke',
    desc: 'Every ready unit on your team launches its own nuke salvo at enemies. Friendlies are still spared.',
  },
  {
    label: '/icbm',
    fill: '/icbm',
    desc: 'Open the chart, lock a target, and launch one missile. Unlimited in god mode. Otherwise buy 5 for 1M coins.',
  },
  {
    label: '/mines [1-8|clear]',
    fill: '/mines',
    desc: 'Lay naval mines behind you (3 by default). They arm after a moment and never hurt you or friendlies.',
  },
  {
    label: '/swap [name]',
    fill: '/swap',
    desc: 'Trade places with a unit. Uses the nearest one, or the leader if nobody is close.',
  },
  {
    label: '/boss [off]',
    fill: '/boss',
    desc: 'Summon the boss group ahead of you. /boss off sends it away. It also shows up about a minute into a match.',
  },
  {
    label: '/guns [1-20]',
    fill: '/guns',
    desc: 'Set rounds per salvo. Use /guns reset for the default.',
  },
  {
    label: '/grow',
    fill: '/grow',
    desc: 'Extend an island you own into nearby shallow water. Click the map after you run it. Needs fill materials from the shop, or enough treasury.',
  },
  {
    label: '/island',
    fill: '/island',
    desc: 'Raise a small new cay in open sea. Click a wide stretch of water after you run it.',
  },
  {
    label: '/spawn',
    fill: '/spawn',
    desc: 'Opens the full map so you can move your unit to an island your side owns, or to an enemy island where you get no shield and they shoot right away. The same map comes up when a match starts and after the unit you were driving is lost.',
  },
  {
    label: 'Kills',
    fill: '',
    desc: 'Every enemy unit you destroy makes that unit 3 percent faster and 6 percent stronger per kill, up to 10 kills. The bonus goes away when the unit is lost.',
  },
  {
    label: '/help',
    fill: '/help',
    desc: 'List every command.',
  },
];
