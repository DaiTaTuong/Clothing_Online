from typing import Literal
from pydantic import BaseModel, ConfigDict, Field


class PrepareRequest(BaseModel):
    model_config = ConfigDict(extra='forbid')
    image: str
    preferred_framing: Literal['auto', 'full_body', 'half_body', 'portrait_upper'] | None = None
    keep_background: bool = True


class Garment(BaseModel):
    model_config = ConfigDict(extra='forbid')
    id: str = Field(min_length=1, max_length=100)
    name: str = ''
    category: str = 'tops'
    slot: str = 'top'
    cut: str = ''
    layer_level: int = 1
    garment_image: str
    garment_mask: str | None = None


class TryOnRequest(BaseModel):
    model_config = ConfigDict(extra='forbid')
    person_image: str
    garments: list[Garment] = Field(min_length=1, max_length=4)
    framing: Literal['full_body', 'half_body', 'portrait_upper'] | None = None
