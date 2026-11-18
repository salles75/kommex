import { broadcastTargets } from './lan-directory';

describe('local network discovery', () => {
  it('announces on every wifi band of the same network', () => {
    const targets = broadcastTargets({
      'Wi-Fi 2.4': [
        {
          address: '192.168.0.20',
          netmask: '255.255.255.0',
          family: 'IPv4',
          mac: '00:00:00:00:00:01',
          internal: false,
          cidr: '192.168.0.20/24',
        },
      ],
      'Wi-Fi 5': [
        {
          address: '192.168.0.21',
          netmask: '255.255.255.0',
          family: 'IPv4',
          mac: '00:00:00:00:00:02',
          internal: false,
          cidr: '192.168.0.21/24',
        },
      ],
    });
    expect(targets).toEqual(['255.255.255.255', '192.168.0.255']);
  });
});
