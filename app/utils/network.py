import socket

_original_getaddrinfo = socket.getaddrinfo


def force_ipv4_dns() -> None:
    def _ipv4_only_getaddrinfo(host, port, family=0, type=0, proto=0, flags=0):
        return _original_getaddrinfo(host, port, socket.AF_INET, type, proto, flags)

    socket.getaddrinfo = _ipv4_only_getaddrinfo


def restore_dns() -> None:

    socket.getaddrinfo = _original_getaddrinfo
