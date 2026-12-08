import os
import uuid
import cloudinary
import cloudinary.uploader

if os.getenv("CLOUDINARY_URL"):
    cloudinary.config(cloudinary_url=os.getenv("CLOUDINARY_URL"))


def upload_bytes(data: bytes, folder: str, resource_type: str = "raw", access_type: str = "authenticated", ext: str = "pdf") -> dict:
    random_id = f"{folder}/{uuid.uuid4().hex}"
    if not os.getenv("CLOUDINARY_URL"):
        return {
            "secure_url": f"https://res.cloudinary.com/edo-mcde-demo/{resource_type}/upload/{random_id}.{ext}",
            "public_id": random_id,
        }
    result = cloudinary.uploader.upload(
        data,
        public_id=random_id,
        resource_type=resource_type,
        type=access_type,
        format=ext,
        overwrite=False,
    )
    return {"secure_url": result["secure_url"], "public_id": result["public_id"]}


def delete_asset(public_id: str, resource_type: str = "raw"):
    if not public_id or not os.getenv("CLOUDINARY_URL"):
        return
    cloudinary.uploader.destroy(public_id, resource_type=resource_type)
