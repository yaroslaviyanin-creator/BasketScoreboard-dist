"""Файловые помощники, одинаково безопасные на macOS и Windows."""
import os
import time


def replace(src, dst, attempts=5, delay=0.03):
    """os.replace с короткими повторами: на Windows файл на миг занят антивирусом или читателем."""
    for i in range(attempts):
        try:
            os.replace(src, dst)
            return
        except PermissionError:
            if i == attempts - 1:
                raise
            time.sleep(delay * (i + 1))


def write_text_atomic(path, text):
    """Пишет UTF-8 во временный файл, закрывает его и только потом заменяет целевой."""
    path = os.fspath(path)
    tmp = path + '.tmp'
    with open(tmp, 'w', encoding='utf-8', newline='') as f:
        f.write(text)
    try:
        replace(tmp, path)
    except OSError:
        try:
            os.remove(tmp)
        except OSError:
            pass
        raise
