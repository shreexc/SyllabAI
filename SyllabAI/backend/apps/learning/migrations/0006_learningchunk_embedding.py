from django.db import migrations, models


class Migration(migrations.Migration):
    dependencies = [("learning", "0005_assistantconversation_assistantmessage")]

    operations = [
        migrations.AddField(
            model_name="learningchunk",
            name="embedding",
            field=models.JSONField(blank=True, default=list),
        ),
    ]