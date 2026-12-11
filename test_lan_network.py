import unittest
from unittest.mock import patch

import server


class LanAddressTest(unittest.TestCase):
    def test_darwin_orders_physical_interfaces_even_with_vpn_default(self):
        nwi = ('IPv4 network interface information\n'
               ' utun7 : flags : 0x1\n address : 198.18.0.1\n'
               ' en3 : flags : 0x5\n address : 10.1.1.21\n'
               ' en0 : flags : 0x5\n address : 192.168.1.40\n'
               'IPv6 network interface information\n')
        interfaces = ('en0: flags=8863<UP,RUNNING>\n\tinet 192.168.1.40 netmask mask\n'
                      'en3: flags=8863<UP,RUNNING>\n\tinet 10.1.1.21 netmask mask\n'
                      'utun7: flags=8051<UP>\n\tinet 10.210.2.1 netmask mask\n')
        with patch.object(server.sys,'platform','darwin'), patch.object(server,'_network_output',side_effect=[nwi,interfaces]), patch.object(server.socket,'socket') as sock:
            sock.return_value.__enter__.return_value.getsockname.return_value=('198.18.0.1',1)
            self.assertEqual(server.lan_ips(),['10.1.1.21','192.168.1.40'])

    def test_real_default_promoted_and_invalid_addresses_discarded(self):
        with patch.object(server,'_interface_ips',return_value=['169.254.1.2','127.0.0.1','192.168.5.10','192.168.2.10','192.168.5.10']), patch.object(server.socket,'socket') as sock:
            sock.return_value.__enter__.return_value.getsockname.return_value=('192.168.2.10',1)
            self.assertEqual(server.lan_ips(),['192.168.2.10','192.168.5.10'])

    def test_detected_vpn_only_does_not_fall_back_to_its_ip(self):
        with patch.object(server,'_interface_ips',return_value=[]), patch.object(server.socket,'socket') as sock:
            sock.return_value.__enter__.return_value.getsockname.return_value=('10.1.1.4',1)
            self.assertEqual(server.lan_ips(),[])


if __name__ == '__main__':
    unittest.main()
