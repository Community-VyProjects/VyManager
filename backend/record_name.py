"""The name a person gives a stored record.

An organization, a site, an instance, an API token, a sign-in provider, a
firewall separator, a user.

It is stored without the spaces around it, and a name of only spaces is no name.
A request model adds its own ``max_length`` with ``Field``; the length is
counted after the spaces are removed.
"""

from typing import Annotated

from pydantic import StringConstraints

RecordName = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1)]
