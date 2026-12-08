/**
 * Where a phone can reach this computer, for Send to your phone (its security design's rule for what opens):
 * each adapter's private IPv4 address (10/8, 172.16/12, 192.168/16), never a VPN's, a virtual machine's or a
 * container's, which a phone can't join. Wi-Fi first, as phones are on Wi-Fi. A VPN that's up is named, since it can
 * keep a phone out. No Electron here, so the tests run in plain Node.
 */
import type { NetworkInterfaceInfo } from "node:os";
import type { PhoneNetworks } from "../src/shared/app-api.ts";

// Adapters no phone joins: tunnels (VPNs, Tailscale, ZeroTier, WireGuard), Apple's peer links, and the bridges
// containers and virtual machines make, by the names macOS, Linux and Windows give them. Docker's bridge sits in
// 172.16/12, a private range, which is why names count and not just addresses. Kept, as phones can join them:
// Windows' Mobile Hotspot ("Local Area Connection* 10"), Hyper-V's external switch (the real network under it), and
// macOS's bridge100 (Internet Sharing; also a virtual machine's, offered after Wi-Fi when both are up). Linux's
// container links are veth<id>, not Windows' vEthernet.
const TUNNELS = /^(utun|tun|tap|wg|ppp|ipsec|zt|tailscale)|wireguard|openvpn|vpn|tap-windows|wintun|fortinet|cisco|anyconnect|globalprotect|zerotier|tailscale/i;
const NOT_A_NETWORK = /^(lo\d*$|docker|br-|veth(?!ernet)|vboxnet|vmnet|virbr|lxc|lxd|cni|flannel|awdl|llw|anpi|ap\d)|loopback|virtualbox|vethernet \(default switch\)|vmware|vbox|wsl|bluetooth|npcap/i;
const WI_FI = /^(en0|wl)|wi-?fi|wireless|wlan/i;

export function phoneNetworks(adapters: NodeJS.Dict<NetworkInterfaceInfo[]>): PhoneNetworks {
  const found = Object.entries(adapters).flatMap(([name, addresses]) => TUNNELS.test(name) || NOT_A_NETWORK.test(name) ? []
    : (addresses ?? []).filter((one) => one.family === "IPv4" && !one.internal && privateAddress(one.address))
      .map((one) => ({ name, address: one.address, network: networkOf(one.address, one.netmask) })));
  // A VPN is up when its adapter has an address of its own beyond the link (macOS keeps idle utun adapters with
  // only IPv6 link-local addresses, which aren't a VPN).
  const vpn = Object.entries(adapters).some(([name, addresses]) => TUNNELS.test(name)
    && (addresses ?? []).some((one) => !one.internal && (one.family === "IPv4" ? !one.address.startsWith("169.254.") : !one.address.toLowerCase().startsWith("fe80"))));
  // Wi-Fi first, then one address per network: two adapters on one network (a desktop's two ports, a cable and
  // Wi-Fi at home) reach the same phones, so they're one choice, not a question.
  const networks = found.sort((one, other) => Number(WI_FI.test(other.name)) - Number(WI_FI.test(one.name)))
    .filter((one, index, all) => all.findIndex((other) => other.network === one.network) === index)
    .map(({ name, address }) => ({ name, address }));
  return { networks, vpn };
}

/** The network an address is on: its address with the host's part masked off. */
function networkOf(address: string, netmask: string): string {
  const mask = netmask.split(".").map(Number);
  return address.split(".").map((part, index) => Number(part) & (mask[index] ?? 0)).join(".");
}

/** A home network's address: 10/8, 172.16/12 or 192.168/16. Not 100.64/10 (carrier and Tailscale's), nor a
 * link-local 169.254 (no network answered). */
export function privateAddress(address: string): boolean {
  const parts = address.split(".").map(Number);
  if (parts.length !== 4 || parts.some((part) => !Number.isInteger(part) || part < 0 || part > 255)) return false;
  const [first, second] = parts as [number, number, number, number];
  return first === 10 || (first === 172 && second >= 16 && second <= 31) || (first === 192 && second === 168);
}
