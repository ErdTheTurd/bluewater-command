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
    desc: 'Your unit drives itself, hunts supplies, and clears and claims land. Works without god mode and stays on across unit jumps until you turn it off.',
  },
  {
    label: '/all-auto-drive [on|off]',
    fill: '/all-auto-drive',
    desc: 'Turns autodrive on or off for every unit on your team so the whole navy can conquer and coordinate together.',
  },
  {
    label: 'E · Board',
    fill: '',
    desc: 'Line up over a friendly carrier or island runway and press E to land, or throttle up to take off with a short speed boost. Neutral strips stay cold until someone claims the island. Each time a jet lands and takes off again it gets a tiny bit more engine speed, plus a little more hull, missiles, turning and fuel, and the longer it flew before landing the bigger the engine boost. A flight under 20 seconds does not count, and the upgrades stay with that jet until it is destroyed. Every jet also carries its own heat-seeking missiles, and you launch one with F when something hot is in front of your nose. They go after jets first, then ships, then tanks, and a hard turn or a hotter target crossing in front can shake one off. A fresh jet carries two, each upgrade adds one more, and from upgrade level 8 the jet carries only heat seekers, twelve of them, so Space launches them too. Landing and rearming refills them. Ships dock the same way jets land. When you are close to a friendly port, pier, runway island shore or carrier, press E to dock, and the ship stays tied up while it refuels, repairs and rearms. Throttle up or press E to undock, but if you have tanks aboard, E unloads one tank at a time, so use the throttle to leave with them. To load tanks, dock the ship and drive your tanks on that island up to the dock, and they board on their own up to how many the ship can carry. If you are under way near a beach, E still unloads tanks ashore. Ships carry fuel that lasts about ten minutes of normal cruising, and the gauge is next to your hull. If a ship runs dry it drifts to a crawl, so dock at a friendly port, pier or runway island, or pull alongside a friendly carrier, and press E to refuel, repair and rearm. Ships have no top speed anymore, so holding W or the up arrow keeps building speed, and letting go lets drag slow you down.',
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
    desc: 'Opens the strike chart, where you can lock onto an enemy unit or an enemy or neutral island and launch one missile. A strike on an island hits the garrison and any enemy units on or near it, and your own units are never hurt. You can also type /icbm <id> for a unit or /icbm island <id> for an island. Launches are unlimited in god mode, and otherwise you can buy 5 for 1M coins. Jets on autodrive use the same launches to call down strikes on their own, with a pause between launches.',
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
  {
    label: '/?treaty [color]',
    fill: '/?treaty ',
    desc: 'Offers a treaty to another navy by its color, like /?treaty green or /?treatyred, and /treaty green works too. The colors are blue, red, purple, green, silver and brown. The other navy has to accept before the treaty starts. If they offer you one, type /accept green to agree or /decline green to say no, and you can end a treaty later with /?breaktreaty green. While a treaty holds, the two navies do not attack each other or claim each other\'s land, and their islands show up checkered in both colors on the map.',
  },
  {
    label: '/upgrade [battery|dock|radar] [island]',
    fill: '/upgrade ',
    desc: 'Build a Coastal Battery (140 supply), Repair Dock (120 supply), or Radar Tower (100 supply) on an island you own. You can also click any owned island on the strategic map (M) or use the quick upgrade bar.',
  },
  {
    label: '/tradeisland <color> <yours> [for <theirs>]',
    fill: '/tradeisland ',
    desc: 'Offer to trade one of your islands for another navy’s island, or use /giveisland <color> <island> to hand an island over.',
  },
  {
    label: '/sharesupply <color> [5-50]',
    fill: '/sharesupply ',
    desc: 'Propose sharing a percentage of your supply income each cycle with an allied navy. Use /acceptdeal <color> or /declinedeal <color> to answer deals.',
  },
];
