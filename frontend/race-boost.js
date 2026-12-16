const lap = Math.PI * 2;
const forwardGap = (from, to) => ((to - from) % lap + lap) % lap;

export function launchBoost(round, start, { from, to }) {
  const gained = Math.max(0, from - to);
  const weight = Math.min(1, Math.log2(gained + 1) / 4);
  return {
    round, start, gained, weight,
    duration: gained ? 2800 + weight * 650 : 1800,
    distance: gained ? 1.12 + weight * .68 : .43,
  };
}

function passingDistance(ship, fleet, time, rate) {
  const { burn } = ship;
  let nearest;
  let gap = 2.25;
  for (const rival of fleet) {
    if (rival === ship || rival.score > ship.score || rival.burn?.round === burn.round) continue;
    const separation = forwardGap(ship.angle, rival.angle);
    if (separation < gap) {
      nearest = rival;
      gap = separation;
    }
  }
  if (!nearest) return burn.distance;
  const speedDifference = Math.max(0, nearest.cruiseSpeed - ship.cruiseSpeed);
  const remaining = Math.max(0, burn.start + burn.duration - time) / 1000;
  return Math.max(burn.distance, (gap + .25) / rate + speedDifference * remaining);
}

export function updateBoosts(fleet, time, moving) {
  for (const ship of fleet) {
    ship.thrust = 0;
    ship.ignition = 0;
    ship.passing = 0;
    const { burn } = ship;
    if (!burn || !moving) continue;
    const age = Math.max(0, time - burn.start);
    const progress = Math.min(1, age / burn.duration);
    ship.thrust = (burn.gained ? 1.24 + burn.weight * .34 : .70) * (1 - progress) ** .57;
    const spark = Math.min(1, age / 105) * Math.max(0, 1 - Math.max(0, age - 120) / (burn.gained ? 1020 : 780)) ** 1.24;
    ship.ignition = spark * (burn.gained ? 1.13 + burn.weight * .17 : .73);
    if (burn.gained) ship.passing = Math.sin(progress * Math.PI) ** .85;
  }
}

// The 2D fallback lets ships coast independently around its fixed camera.
export function advanceFleet(fleet, time, moving, rate) {
  updateBoosts(fleet, time, moving);
  for (const ship of fleet) ship.angle = ship.cruiseAngle + ship.orbitLead;
  for (const ship of fleet) {
    const { burn } = ship;
    if (!burn || !moving) continue;
    const progress = Math.min(1, Math.max(0, time - burn.start) / burn.duration);
    const advance = 1 - (1 - progress) ** 1.66;
    if (burn.travelled === undefined) {
      if (burn.gained && progress < .6) burn.distance = passingDistance(ship, fleet, time, rate);
      // Late subscribers join the current effect without replaying its elapsed movement.
      burn.travelled = progress < .10 ? 0 : advance;
    }
    const increment = Math.max(0, advance - burn.travelled) * burn.distance * rate;
    burn.travelled = advance;
    ship.orbitLead += increment;
    ship.angle += increment;
  }
}

// The server sends the fleet in standings order. Keep one moving front so
// independent lane speeds cannot lap the leader while the scores are steady.
export function followStandings(fleet, front, dt, lanes) {
  for (const [i, ship] of fleet.entries()) {
    const row = Math.floor(i / lanes.length);
    const lane = i % lanes.length;
    const gap = i < 3 ? i * .16 : .44 + (i - 3) * .041;
    const target = gap - Math.min(gap * .22, ship.thrust * .024);
    const radius = lanes[(lane + row * 2) % lanes.length];
    // A promotion closes the gap fast. A demotion slows down without reversing.
    const delta = target - (ship.gap ?? target);
    ship.gap = (ship.gap ?? target) + Math.min(.34 * dt, delta * (1 - Math.exp(-dt * (i < 3 ? 7 : 4))));
    ship.track = (ship.track ?? radius) + (radius - (ship.track ?? radius)) * (1 - Math.exp(-dt * 4));
    ship.angle = front - ship.gap;
    ship.radius = ship.track + ship.passing * .65;
  }
}
