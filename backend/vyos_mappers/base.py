"""
Base classes for VyOS command mappers.

Provides the foundation for version-specific command translation.
"""

from abc import ABC
from typing import Callable, Dict, FrozenSet, Iterable, Tuple, Type, Union


class BaseFeatureMapper(ABC):
    """
    Base class for feature-specific mappers.

    Each feature (DHCP, interfaces, firewall, etc.) creates its own
    mapper class that inherits from this.
    """

    def __init__(self, version: str):
        self.version = version


class VersionedNodeMapper(BaseFeatureMapper):
    """
    Base class for a mapper whose feature has nodes only some VyOS versions have.

    The shared class of the feature sets ``_VERSIONED_NODES``: each such node
    and every path method under it, which only a version subclass defines.
    Capabilities, the builder and the config parse read ``versioned_nodes``
    instead of the version string.
    """

    _VERSIONED_NODES: Dict[str, Tuple[str, ...]]

    #: What ``require_node`` names in its refusal. A feature that is a single
    #: version-only node leaves ``{node}`` out.
    _NODE_LABEL: str = "{node}"

    def versioned_nodes(self) -> FrozenSet[str]:
        """The nodes whose path methods are all on this mapper."""
        return frozenset(
            node
            for node, methods in self._VERSIONED_NODES.items()
            if all(callable(getattr(self, method, None)) for method in methods)
        )

    def require_node(self, node: str) -> None:
        """Raise ``ValueError``, which the routers answer with 400, for a node this device lacks."""
        if node not in self.versioned_nodes():
            raise ValueError(f"{self._NODE_LABEL.format(node=node)} is not supported on this device")


class CommandMapperRegistry:
    """
    Registry for all feature mappers.

    This allows the system to automatically discover and use all
    available mappers without manual configuration.

    Supports both direct mapper classes and factory functions for
    version-specific mapper selection.
    """

    _features: Dict[str, Union[Type[BaseFeatureMapper], Callable[[str], BaseFeatureMapper]]] = {}

    @classmethod
    def register_feature(
        cls,
        name: str,
        mapper_or_factory: Union[Type[BaseFeatureMapper], Callable[[str], BaseFeatureMapper]]
    ):
        """
        Register a feature mapper class or factory function.

        Args:
            name: Feature identifier (e.g., "interface_ethernet")
            mapper_or_factory: Either:
                - A mapper class (will be instantiated with version)
                - A factory function that takes version and returns mapper instance

        Examples:
            # Register a class
            CommandMapperRegistry.register_feature("interface_dummy", DummyInterfaceMapper)

            # Register a factory function
            CommandMapperRegistry.register_feature("interface_ethernet", get_ethernet_mapper)
        """
        cls._features[name] = mapper_or_factory

    @classmethod
    def get_mapper(cls, feature: str, version: str) -> BaseFeatureMapper:
        """
        Get a mapper instance for a specific feature and version.

        Args:
            feature: Feature identifier
            version: VyOS version string (e.g., "1.4", "1.5")

        Returns:
            Mapper instance for the specified feature and version
        """
        if feature not in cls._features:
            raise ValueError(f"Unknown feature: {feature}")

        mapper_or_factory = cls._features[feature]

        # Check if it's a class or a callable factory
        if isinstance(mapper_or_factory, type):
            # It's a class - instantiate it
            return mapper_or_factory(version)
        else:
            # It's a factory function - call it
            return mapper_or_factory(version)

    @classmethod
    def get_mappers(cls, features: Iterable[str], version: str) -> Dict[str, BaseFeatureMapper]:
        """Get mapper instances for the given feature names only."""
        return {name: cls.get_mapper(name, version) for name in features}

    @classmethod
    def get_all_mappers(cls, version: str) -> Dict[str, BaseFeatureMapper]:
        """
        Get all mapper instances for a specific version.

        Args:
            version: VyOS version string (e.g., "1.4", "1.5")

        Returns:
            Dictionary mapping feature names to mapper instances
        """
        return cls.get_mappers(tuple(cls._features), version)
