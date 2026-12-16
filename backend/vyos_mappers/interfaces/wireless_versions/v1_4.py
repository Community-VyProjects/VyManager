"""VyOS 1.4 wireless interface mapper.

Holds what only 1.4 has (lab ``node.def``): the per-interface ``country-code``
and its value list. 1.5 keeps the regulatory domain in ``system wireless
country-code``. The builder already called ``_require_interface_node`` before
it reaches these paths, so they do not check again.
"""

from typing import List

from ..wireless import WirelessInterfaceMapper

# Lab ``allowed:`` line of ``interfaces wireless <wlanN> country-code``.
_COUNTRY_CODES = (
    "00 ad ae af ai al am an ar as at au aw az ba bb bd be bf bg bh bl bm bn bo br bs bt by bz ca cf ch ci cl cn "
    "co cr cu cx cy cz de dk dm do dz ec ee eg es et fi fm fr gb gd ge gf gh gl gp gr gt gu gy hk hn hr ht hu id "
    "ie il in ir is it jm jo jp ke kh kn kp kr kw ky kz lb lc li lk ls lt lu lv ma mc md me mf mh mk mn mo mp mq "
    "mr mt mu mv mw mx my ng ni nl no np nz om pa pe pf pg ph pk pl pm pr pt pw py qa re ro rs ru rw sa se sg si "
    "sk sn sr sv sy tc td tg th tn tr tt tw tz ua ug us uy uz vc ve vi vn vu wf ws ye yt za zw"
).split()


class WirelessMapper_v1_4(WirelessInterfaceMapper):
    """Wireless interface mapper for VyOS 1.4."""

    def country_code_values(self) -> List[str]:
        return list(_COUNTRY_CODES)

    # ========================================================================
    # Interface paths
    # ========================================================================

    def get_country_code(self, interface: str, code: str) -> List[str]:
        return self._base(interface) + ["country-code", code]

    def get_country_code_path(self, interface: str) -> List[str]:
        return self._base(interface) + ["country-code"]
