import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { createSocket, type RemoteInfo, type Socket } from 'node:dgram';
import { networkInterfaces, type NetworkInterfaceInfo } from 'node:os';

import { environment } from '../config/environment';
import { DatabaseService } from '../database/database.service';
import { sameCompany } from './company-name';

export const LAN_PORT = 53530;

export interface LanPeer {
  name: string;
  url: string;
  hasUsers: boolean;
  principal: boolean;
}

interface HereMessage {
  v: 1;
  op: 'here';
  name: string;
  url: string;
  hasUsers: boolean;
  principal: boolean;
}

@Injectable()
export class LanDirectory implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(LanDirectory.name);
  private socket: Socket | null = null;

  constructor(private readonly database: DatabaseService) {}

  onModuleInit(): void {
    const env = environment();
    if (!env.KOMMEX_LAN_NAME || !env.KOMMEX_LAN_PORT) return;
    const socket = createSocket('udp4');
    socket.on('error', (error) => {
      this.logger.warn(`A descoberta na rede local parou: ${error.message}`);
      socket.close();
      if (this.socket === socket) this.socket = null;
    });
    socket.on('message', (message, remote) => {
      void this.answer(message, remote);
    });
    socket.bind(LAN_PORT, () => {
      try {
        socket.setBroadcast(true);
      } catch (error) {
        this.logger.warn(
          `A descoberta na rede local não abriu o anúncio: ${error instanceof Error ? error.message : 'erro'}`,
        );
      }
    });
    this.socket = socket;
  }

  onModuleDestroy(): void {
    this.socket?.close();
    this.socket = null;
  }

  ownUrl(): string | null {
    const env = environment();
    if (!env.KOMMEX_LAN_NAME || !env.KOMMEX_LAN_PORT) return null;
    return `http://${env.KOMMEX_LAN_NAME}:${env.KOMMEX_LAN_PORT}`;
  }

  find(name: string, waitMs = 900): Promise<LanPeer[]> {
    const socket = this.socket;
    if (!socket) return Promise.resolve([]);
    const own = this.ownUrl();
    return new Promise((resolve) => {
      const found = new Map<string, LanPeer>();
      const locals = localAddresses();
      const onMessage = (message: Buffer, remote: RemoteInfo): void => {
        const peer = readHere(message);
        if (!peer || !sameCompany(peer.name, name)) return;
        if (locals.has(remote.address)) return;
        if (own && peer.url.toLowerCase() === own.toLowerCase()) return;
        const port = peerPort(peer.url);
        const url = `http://${remote.address}:${port}`;
        found.set(url, { ...peer, url });
      };
      socket.on('message', onMessage);
      const packet = Buffer.from(JSON.stringify({ v: 1, op: 'find', name }));
      let sent = false;
      for (const target of broadcastTargets()) {
        try {
          socket.send(packet, LAN_PORT, target);
          sent = true;
        } catch {
          // Uma faixa da rede pode recusar o anúncio. As outras continuam.
        }
      }
      if (!sent) {
        socket.off('message', onMessage);
        resolve([]);
        return;
      }
      setTimeout(() => {
        socket.off('message', onMessage);
        resolve([...found.values()]);
      }, waitMs).unref?.();
    });
  }

  findPrincipal(waitMs = 900): Promise<LanPeer | null> {
    const socket = this.socket;
    if (!socket) return Promise.resolve(null);
    const own = this.ownUrl();
    return new Promise((resolve) => {
      const found = new Map<string, LanPeer>();
      const locals = localAddresses();
      const onMessage = (message: Buffer, remote: RemoteInfo): void => {
        const peer = readHere(message);
        if (!peer?.principal) return;
        if (locals.has(remote.address)) return;
        if (own && peer.url.toLowerCase() === own.toLowerCase()) return;
        const port = peerPort(peer.url);
        const url = `http://${remote.address}:${port}`;
        found.set(url, { ...peer, url });
      };
      socket.on('message', onMessage);
      const packet = Buffer.from(JSON.stringify({ v: 1, op: 'find-principal' }));
      let sent = false;
      for (const target of broadcastTargets()) {
        try {
          socket.send(packet, LAN_PORT, target);
          sent = true;
        } catch {
          // Uma faixa da rede pode recusar o anúncio. As outras continuam.
        }
      }
      if (!sent) {
        socket.off('message', onMessage);
        resolve(null);
        return;
      }
      setTimeout(() => {
        socket.off('message', onMessage);
        const peers = [...found.values()];
        if (peers.length > 1) {
          this.logger.warn('Há mais de um computador principal nesta rede. O primeiro anúncio foi usado.');
        }
        resolve(peers[0] ?? null);
      }, waitMs).unref?.();
    });
  }

  private async answer(message: Buffer, remote: RemoteInfo): Promise<void> {
    const socket = this.socket;
    const url = this.ownUrl();
    if (!socket || !url) return;
    let body: { op?: string; name?: string };
    try {
      body = JSON.parse(message.toString('utf8')) as { op?: string; name?: string };
    } catch {
      return;
    }
    if (body.op === 'find-principal') {
      if (!environment().KOMMEX_PRINCIPAL) return;
      const company = await this.company();
      const reply: HereMessage = {
        v: 1,
        op: 'here',
        name: company?.name ?? environment().KOMMEX_LAN_NAME ?? 'Kommex',
        url,
        hasUsers: company?.hasUsers ?? false,
        principal: true,
      };
      socket.send(Buffer.from(JSON.stringify(reply)), remote.port, remote.address);
      return;
    }
    if (body.op !== 'find' || typeof body.name !== 'string') return;
    const company = await this.company();
    if (!company || !sameCompany(company.name, body.name)) return;
    const reply: HereMessage = {
      v: 1,
      op: 'here',
      name: company.name,
      url,
      hasUsers: company.hasUsers,
      principal: environment().KOMMEX_PRINCIPAL === true,
    };
    socket.send(Buffer.from(JSON.stringify(reply)), remote.port, remote.address);
  }

  private async company(): Promise<{ name: string; hasUsers: boolean } | null> {
    const result = await this.database.pool.query<{ name: string; has_users: boolean }>(
      `SELECT o.name,
              EXISTS (
                SELECT 1 FROM organization_memberships m WHERE m.organization_id = o.id
              ) AS has_users
       FROM organizations o
       WHERE o.active
       ORDER BY o.created_at
       LIMIT 1`,
    );
    const row = result.rows[0];
    if (!row) return null;
    return { name: row.name, hasUsers: row.has_users };
  }
}

export function broadcastTargets(interfaces: NodeJS.Dict<NetworkInterfaceInfo[]> = networkInterfaces()): string[] {
  const targets = new Set<string>(['255.255.255.255']);
  for (const entries of Object.values(interfaces)) {
    for (const entry of entries ?? []) {
      if (entry.family !== 'IPv4' || entry.internal) continue;
      const broadcast = ipv4Broadcast(entry.address, entry.netmask);
      if (broadcast) targets.add(broadcast);
    }
  }
  return [...targets];
}

function localAddresses(): Set<string> {
  const addresses = new Set<string>(['127.0.0.1']);
  for (const entries of Object.values(networkInterfaces())) {
    for (const entry of entries ?? []) {
      if (entry.family === 'IPv4') addresses.add(entry.address);
    }
  }
  return addresses;
}

function ipv4Broadcast(address: string, netmask: string): string | null {
  const ip = octets(address);
  const mask = octets(netmask);
  if (!ip || !mask) return null;
  return ip.map((part, index) => (part | (~mask[index]! & 255)) & 255).join('.');
}

function octets(value: string): number[] | null {
  const parts = value.split('.');
  if (parts.length !== 4) return null;
  const numbers = parts.map((part) => Number(part));
  if (numbers.some((part) => !Number.isInteger(part) || part < 0 || part > 255)) return null;
  return numbers;
}

function peerPort(url: string): string {
  try {
    const port = new URL(url).port;
    return port || '53000';
  } catch {
    return '53000';
  }
}

function readHere(message: Buffer): LanPeer | null {
  try {
    const body = JSON.parse(message.toString('utf8')) as Partial<HereMessage>;
    if (body.op !== 'here' || body.v !== 1) return null;
    if (typeof body.name !== 'string' || typeof body.url !== 'string') return null;
    if (!body.url.startsWith('http://')) return null;
    return {
      name: body.name,
      url: body.url,
      hasUsers: Boolean(body.hasUsers),
      principal: body.principal === true,
    };
  } catch {
    return null;
  }
}
