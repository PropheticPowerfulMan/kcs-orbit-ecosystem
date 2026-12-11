def prepare_official_portrait_change(instance, validated_data):
    """Only a validated, explicit registry photo field is a portrait command."""
    if instance is None or not hasattr(instance, '__dict__'):
        return
    values = validated_data.get('user', validated_data)
    if not isinstance(values, dict):
        values = {}
    action = ('REPLACE' if values.get('photo_data') else 'REMOVE') if 'photo_data' in values else None
    instance._registry_portrait_action = action
    owner = getattr(instance, 'user', None)
    if owner is not None and hasattr(owner, '__dict__'):
        owner._registry_portrait_action = action


class OfficialPortraitUpdateMixin:
    def update(self, instance, validated_data):
        prepare_official_portrait_change(instance, validated_data)
        return super().update(instance, validated_data)
