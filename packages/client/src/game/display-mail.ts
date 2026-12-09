import type { MailPayload, Memo } from '@twnr/shared';
import type { GameContext } from './types.js';
import { render } from './renderer.js';
import { CLAN, COMBAT, DEFENSES, MAIL, PLANET, PORT, TOW } from './messages/index.js';

type MailCtx = Pick<GameContext, 'io'>;

function pad(n: number): string {
    return String(n).padStart(2, '0');
}

export function formatMailTime(iso: string): string {
    const d = new Date(iso);
    const h = d.getHours();
    const ampm = h >= 12 ? 'PM' : 'AM';
    const h12 = h % 12 || 12;
    const time = `${pad(h12)}:${pad(d.getMinutes())}:${pad(d.getSeconds())} ${ampm}`;
    const date = `${pad(d.getMonth() + 1)}/${pad(d.getDate())}/${pad(d.getFullYear() % 100)}`;
    return `${time} S.D. ${date}`;
}

/** Renders a stored event envelope as a one-line mail body, sharing the live-alert templates. */
function payloadLine(payload: MailPayload): string | null {
    const p = payload as Record<string, unknown>;
    switch (payload.type) {
        case 'shipTowed':
            return render(TOW.shipTowedAlert, {
                name: p.byName,
                from: p.fromSector,
                to: p.toSector,
            });
        case 'shipTowReleased':
            return render(TOW.shipTowReleasedAlert, { name: p.byName, sector: p.sector });
        case 'towAttached':
            return render(TOW.towAttachedAlert, { name: p.towingName });
        case 'towReleased':
            return render(TOW.towReleasedAlert, { name: p.towedName });
        case 'clanMembershipChanged':
            return render(CLAN.droppedFromClan, { clan: p.clanName, name: p.byName });
        case 'clanTransferReceived': {
            const kind = p.kind as string;
            const label =
                kind === 'mines'
                    ? (p.mineType as string) === 'seeker'
                        ? 'Limpet mines'
                        : 'Proximity mines'
                    : kind;
            let line = render(CLAN.transferReceived, {
                delivered: p.delivered,
                label,
                name: p.fromName,
            });
            if (kind !== 'credits' && (p.delivered as number) < (p.quantity as number)) {
                line += render(CLAN.transferReceivedDiscarded, {
                    discarded: (p.quantity as number) - (p.delivered as number),
                });
            }
            return line;
        }
        case 'planetDestroyedReported':
            return render(PLANET.planetDestroyedReported, {
                name: p.byName,
                planet: p.planetName,
                sector: p.sector,
            });
        case 'planetClaimedReported':
            return render(PLANET.planetClaimedReported, {
                name: p.byName,
                planet: p.planetName,
                sector: p.sector,
            });
        case 'planetCollisionReported':
            return render(PLANET.planetCollisionReported, {
                planet: p.planetName,
                collidingWith: p.collidingWith,
                sector: p.sector,
            });
        case 'planetDestroyed': {
            const fate = render(
                p.cause === 'buster' ? PLANET.planetFateBuster : PLANET.planetFateCollision,
            );
            return render(
                p.wasOnPlanet ? PLANET.planetDestroyedBeneathYou : PLANET.planetDestroyedInSector,
                { name: p.planetName, fate },
            );
        }
        case 'portConstructionReported': {
            const tpl =
                p.event === 'completed'
                    ? PORT.constructionCompleted
                    : p.event === 'halted'
                      ? PORT.constructionHalted
                      : PORT.constructionAdvanced;
            return render(tpl, {
                port: p.portName,
                sector: p.sector,
                day: p.day,
                daysRequired: p.daysRequired,
                ore: p.ore,
                org: p.org,
                equ: p.equ,
            });
        }
        case 'seekerMineRemoved':
            return render(DEFENSES.alertLimpetRemoved, { name: p.victimName });
        case 'seekerMinePickedUp':
            return render(DEFENSES.limpetLatched, { target: p.targetOwnerName, sector: p.sector });
        case 'sectorDronesReported': {
            const tpl =
                p.event === 'intrusion'
                    ? DEFENSES.alertIntrusion
                    : p.event === 'attacked'
                      ? DEFENSES.alertAttacked
                      : p.event === 'destroyed'
                        ? DEFENSES.alertDestroyed
                        : p.event === 'ambushed'
                          ? p.victimDestroyed
                              ? DEFENSES.alertAmbushedKill
                              : DEFENSES.alertAmbushed
                          : p.event === 'tollPaid'
                            ? DEFENSES.alertTollPaid
                            : DEFENSES.alertRetreated;
            return render(tpl, {
                intruder: p.intruderName,
                sector: p.sector,
                lost: p.dronesLost,
                remaining: p.dronesRemaining,
                toll: p.tollCredits ?? 0,
            });
        }
        case 'sectorMinesReported': {
            const tpl =
                p.event === 'disrupted'
                    ? DEFENSES.alertMinesDisrupted
                    : p.victimDestroyed
                      ? DEFENSES.alertMinesDetonatedKill
                      : DEFENSES.alertMinesDetonated;
            return render(tpl, {
                intruder: p.intruderName,
                sector: p.sector,
                lost: p.minesLost,
                remaining: p.minesRemaining,
            });
        }
        case 'proximityMineHit':
            return render(p.destroyed ? DEFENSES.proximityHitDestroyed : DEFENSES.proximityHit, {
                detonations: p.detonations,
                damage: p.damage,
                drones: p.dronesLost,
                shields: p.shieldsLost,
            });
        case 'offensiveDronesAttack':
            return (
                render(COMBAT.offensiveAmbush) +
                ' ' +
                render(COMBAT.ambushLosses, { shields: p.shieldsLost, drones: p.dronesLost })
            );
        case 'shipAttacked': {
            const vars = {
                attacker: p.attackerName,
                sector: p.sector,
                shields: p.defenderShieldsLost,
                drones: p.defenderDronesLost,
            };
            if (p.destroyed) return render(COMBAT.alertShipDestroyed, vars);
            if ((p.defenderShieldsLost as number) > 0 && (p.defenderDronesLost as number) > 0) {
                return render(COMBAT.alertShipAttacked, vars);
            }
            if ((p.defenderShieldsLost as number) > 0) {
                return render(COMBAT.alertShipShieldsLost, vars);
            }
            return render(COMBAT.alertShipDronesLost, vars);
        }
        default:
            return null;
    }
}

function bodyLines(entry: Memo): string[] {
    if (entry.payload) {
        const line = payloadLine(entry.payload);
        if (line !== null) {
            return [render(MAIL.mailBodyLine, { line: line.replace(/^[\r\n]+/, '') })];
        }
    }
    const text = entry.body ?? `(${entry.kind})`;
    return text.split(/\r?\n/).map((line) => render(MAIL.mailBodyLine, { line }));
}

export function renderMailEntry(ctx: MailCtx, entry: Memo): void {
    if (entry.senderName !== null) {
        ctx.io.term.writeln(
            render(MAIL.mailReceivedFromHeader, {
                name: entry.senderName,
                time: formatMailTime(entry.createdAt),
            }),
        );
    }
    for (const line of bodyLines(entry)) {
        ctx.io.term.writeln(line);
    }
}

export function renderMailEntries(ctx: MailCtx, entries: Memo[]): void {
    for (const m of entries) renderMailEntry(ctx, m);
}
